import {CONSTANTS} from './constants.js';
import ModuleSelect from './asset-report/module-select.js';
import { ExtractJournalEntryAssets } from './assets/journal.js';
import { progressDialog } from './progress-dialog.js';
import { SceneImages } from './assets/scene.js';

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Report on assets
 */
export default class AssetReport extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor({scene = null} = {}) {
    super();
    this.allowedModules = [];
    this.domParser = new DOMParser();
    this._webExternal = true;
    this.sceneName = scene?.name || '';
    this.mode = scene ? AssetReport.Modes.Scene : AssetReport.Modes.World;
    /** @type {Object} */
    this.moduleToCheck = null;

    this.assetMaps = {
      [AssetReport.Sources.Actor]: new Map(),
      [AssetReport.Sources.Item]: new Map(),
      [AssetReport.Sources.JournalEntry]: new Map(),
      [AssetReport.Sources.Macro]: new Map(),
      [AssetReport.Sources.Playlist]: new Map(),
      [AssetReport.Sources.RollTable]: new Map(),
      [AssetReport.Sources.Scene]: new Map(),
    };

    /**
     * @type {AssetDetails[]}
     */
    this.toProcess = [];
    /**
     * Stores a lookup for whether assets resolve successfully
     * @type {Map<string, boolean>}
     */
    this.assetResolver = new Map();

    let templates = [
      'templates/asset-report/partials/details.html',
    ];

    templates = templates.map(t => `modules/scene-packer/${t}`);
    (foundry.applications.handlebars?.loadTemplates ?? loadTemplates)(templates);

    if (scene) {
      this.runReport({scene: scene});
    } else {
      new DialogV2({
        window: {title: 'SCENE-PACKER.asset-report.name'},
        content: `<p>${game.i18n.localize('SCENE-PACKER.asset-report.selector')}</p><hr>`,
        buttons: [
          {
            action: 'world',
            icon: 'fas fa-globe',
            label: 'World',
            default: true,
            callback: () => {
              this.runReport();
            },
          },
          {
            action: 'module',
            icon: 'fas fa-atlas',
            label: 'Module',
            callback: () => {
              let modules = game.modules.filter(m => m.packs?.size && m.active);
              let content = `<p>${game.i18n.localize('SCENE-PACKER.asset-report.module-select.mini')}</p>`;
              if (!modules.length) {
                content += `<p>${game.i18n.localize('SCENE-PACKER.asset-report.module-select.none')}</p>`;
              } else {
                content += '<select name="module-name">';
                modules.forEach(m => {
                  content += `<option value="${m.id}">${m.id}</option>`;
                });
                content += '</select>';
              }
              content += '<hr>';
              new DialogV2({
                window: {title: 'SCENE-PACKER.asset-report.name'},
                content: content,
                buttons: [
                  {
                    action: 'next',
                    icon: 'fas fa-check',
                    label: 'Next',
                    default: true,
                    callback: (event, button) => {
                      let moduleName = button.form.elements['module-name']?.value;
                      if (moduleName) {
                        this.runReport({moduleName});
                      }
                    },
                  },
                  {
                    action: 'cancel',
                    icon: 'fas fa-times',
                    label: 'Cancel',
                  },
                ],
              }).render({force: true});
            },
          },
        ],
      }).render({force: true});
    }
  }

  /**
   * Runs the Asset Report
   * @param {Object|null} scene - The specific Scene to run a report against or null to report on everything.
   * @param {String} moduleName - The module name to run the report against.
   */
  runReport({scene = null, moduleName = ''} = {}) {
    if (moduleName) {
      this.mode = AssetReport.Modes.Module;
      const module = game.modules.get(moduleName);
      if (module) {
        this.moduleToCheck = module;
      } else {
        return;
      }
    }
    const selectModules = new Promise((resolve, reject) => new ModuleSelect(resolve, reject, {
      mode: this.mode,
      scene,
    }).render({force: true}));
    selectModules.then(async ({selections, webExternal} = result) => {
      this.allowedModules = selections;
      this._webExternal = webExternal;
      const di = progressDialog('SCENE-PACKER.asset-report.name', `<p>${game.i18n.format('SCENE-PACKER.asset-report.wait', {
        type: AssetReport.Sources.Scene,
      })}</p>`, () => this.close());
      await this.ParseSceneAssets(scene);
      if (!scene) {
        di.setContent(`<p>${game.i18n.format('SCENE-PACKER.asset-report.wait', {
          type: AssetReport.Sources.Actor,
        })}</p>`);
        await this.ParseActorAssets();
        di.setContent(`<p>${game.i18n.format('SCENE-PACKER.asset-report.wait', {
          type: AssetReport.Sources.JournalEntry,
        })}</p>`);
        await this.ParseJournalAssets();
        di.setContent(`<p>${game.i18n.format('SCENE-PACKER.asset-report.wait', {
          type: AssetReport.Sources.Item,
        })}</p>`);
        await this.ParseItemAssets();
        di.setContent(`<p>${game.i18n.format('SCENE-PACKER.asset-report.wait', {
          type: AssetReport.Sources.Playlist,
        })}</p>`);
        await this.ParsePlaylistAssets();
        di.setContent(`<p>${game.i18n.format('SCENE-PACKER.asset-report.wait', {
          type: AssetReport.Sources.Macro,
        })}</p>`);
        await this.ParseMacroAssets();
        di.setContent(`<p>${game.i18n.format('SCENE-PACKER.asset-report.wait', {
          type: AssetReport.Sources.RollTable,
        })}</p>`);
        await this.ParseRollTableAssets();
      }
      if (di && typeof di.close === 'function') {
        // Wrap in a setTimeout to make sure the application has finished rendering it, otherwise it won't close.
        setTimeout(() => {
          di.close();
        }, 0);
      }

      /**
       * Keep track of the original request URL in an ordered array.
       * @type {string[]}
       */
      const assetRequests = [];
      /**
       * Keep track of the asset responses in the same order as the asset requests.
       * @type {Response[]}
       */
      const assetResponses = [];

      // Resolve the assets to see if they exist on the server.
      const totalToResolve = this.assetResolver.size;
      if (!totalToResolve) {
        return DialogV2.prompt({
          window: {title: 'SCENE-PACKER.asset-report.no-assets'},
          content: `<p>${game.i18n.localize('SCENE-PACKER.asset-report.no-assets-details')}</p>`,
          ok: {label: 'Close'},
          rejectClose: false,
        });
      }
      const d = progressDialog('SCENE-PACKER.asset-report.processing-assets', `<p>${game.i18n.format('SCENE-PACKER.asset-report.processing-assets-count', {
        count: 0,
        total: totalToResolve,
      })}</p>`, () => this.close());

      const resolveAsset = async (iterator) => {
        for (let [index, assetRequest] of iterator) {
          d.setContent(`<p>${game.i18n.format('SCENE-PACKER.asset-report.processing-assets-count', {
            count: index + 1,
            total: totalToResolve,
          })}</p>`);
          // Set via index position due to concurrency
          assetRequests[index] = assetRequest;
          assetResponses[index] = await AssetReport.FetchWithTimeout(assetRequest, {
            method: 'HEAD',
          });
        }
      };

      const iterator = Array.from(this.assetResolver.keys()).entries();
      const workers = new Array(Math.min(10, totalToResolve)).fill(iterator).map(resolveAsset);

      Promise.allSettled(workers).then(() => {
        if (d && typeof d.close === 'function') {
          // Wrap in a setTimeout to make sure the application has finished rendering it, otherwise it won't close.
          setTimeout(() => {
            d.close();
          }, 0);
        }
        // Store whether the asset resolves.
        for (let i = 0; i < assetResponses.length; i++) {
          const response = assetResponses[i];
          const request = assetRequests[i];
          this.assetResolver.set(request, response?.ok || false);
        }
        // Update each asset reference with the new dependency value.
        this.toProcess.forEach(assetDetail => {
          if (this.assetResolver.has(assetDetail.asset)) {
            assetDetail.hasDependency = assetDetail.hasDependency || !this.assetResolver.get(assetDetail.asset);
          }
          const entityData = this.assetMaps[assetDetail.parentType].get(assetDetail.parentID);
          if (entityData) {
            entityData.assetDetails.push(assetDetail);
          }
        });
        // Calculate the overall dependency values.
        Object.values(AssetReport.Sources).forEach(type => {
          for (const entry of this.assetMaps[type].values()) {
            entry.hasDependencies = entry.assetDetails.some(a => a.hasDependency);
          }
        });

        // Render the Asset Report details
        this.render({force: true});
      });
    }).catch(() => {
      // NOOP
    });
  }

  /** @inheritDoc */
  static DEFAULT_OPTIONS = {
    id: 'asset-report',
    classes: ['asset-report'],
    window: { title: 'SCENE-PACKER.asset-report.name' },
    position: { width: 680 },
    actions: {
      copy: AssetReport.prototype._onCopy,
    },
  };

  /** @inheritDoc */
  static PARTS = {
    main: { template: 'modules/scene-packer/templates/asset-report/report.html', scrollable: ['.report-details'] },
  };

  /** @inheritDoc */
  async _prepareContext() {
    const assetData = this.getAssetData();
    const dependencies = {};
    for (const [key, value] of Object.entries(assetData)) {
      dependencies[key] = value.filter(d => d.hasDependencies).length;
    }
    return {
      sources: AssetReport.Sources,
      sceneName: this.sceneName,
      mode: this.mode,
      dependencies,
      ...assetData,
    };
  }

  /**
   * @return {{actors: AssetDetails[], macros: AssetDetails[], tables: AssetDetails[], playlists: AssetDetails[], scenes: AssetDetails[], items: AssetDetails[], journals: AssetDetails[]}}
   */
  getAssetData() {
    return {
      actors: Array.from(this.assetMaps[AssetReport.Sources.Actor].values())
        .sort((a, b) => a.name.localeCompare(b.name)),
      items: Array.from(this.assetMaps[AssetReport.Sources.Item].values())
        .sort((a, b) => a.name.localeCompare(b.name)),
      journals: Array.from(this.assetMaps[AssetReport.Sources.JournalEntry].values())
        .sort((a, b) => a.name.localeCompare(b.name)),
      macros: Array.from(this.assetMaps[AssetReport.Sources.Macro].values())
        .sort((a, b) => a.name.localeCompare(b.name)),
      playlists: Array.from(this.assetMaps[AssetReport.Sources.Playlist].values())
        .sort((a, b) => a.name.localeCompare(b.name)),
      tables: Array.from(this.assetMaps[AssetReport.Sources.RollTable].values())
        .sort((a, b) => a.name.localeCompare(b.name)),
      scenes: Array.from(this.assetMaps[AssetReport.Sources.Scene].values())
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** @inheritDoc */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;
    html.querySelectorAll('.asset-list span.tag.toggle-dependencies').forEach(el => el.addEventListener('click', this._onToggleDependencies.bind(this)));
    html.querySelectorAll('h2').forEach(el => el.addEventListener('click', this._onToggleDependenciesList.bind(this)));
    html.querySelector('#hide-ok')?.addEventListener('change', this._onToggleHideOk.bind(this));
  }

  /**
   * Handle copy button
   * @private
   */
  _onCopy(event) {
    event.preventDefault();

    const assetData = this.getAssetData();
    const data = {};
    Object.keys(assetData).forEach(k => {
      const entities = assetData[k].filter(d => d.hasDependencies);
      if (entities.length) {
        entities.forEach(entity => {
          entity.assetDetails = entity.assetDetails.filter(d => d.hasDependency);
        });
        data[k] = entities;
      }
    });
    const text = JSON.stringify(data, null, 2);

    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'absolute';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    document.body.removeChild(el);

    ui.notifications.info(
      game.i18n.localize('SCENE-PACKER.asset-report.copied-to-clipboard'),
      {},
    );
  }

  /**
   * Handle showing or hiding the display of location dependencies
   * @private
   */
  _onToggleDependencies(event) {
    event.preventDefault();
    const tag = event.currentTarget;
    const text = tag.querySelector('span');
    const show = game.i18n.localize('SCENE-PACKER.asset-report.show');
    const hide = game.i18n.localize('SCENE-PACKER.asset-report.hide');
    text.textContent = text.textContent === show ? hide : show;
    tag.closest('.overview').parentElement.querySelectorAll(':scope > .dependencies').forEach(el => el.classList.toggle('hidden'));
  }

  /**
   * Handle showing or hiding the list of dependencies
   * @private
   */
  _onToggleDependenciesList(event) {
    event.preventDefault();
    const tag = event.currentTarget;
    tag.querySelector('i.fas')?.classList.toggle('fa-angle-double-down');
    tag.querySelector('i.fas')?.classList.toggle('fa-angle-double-up');
    tag.parentElement.querySelectorAll(':scope > ul').forEach(el => el.classList.toggle('hidden'));
  }

  /**
   * Handle showing or hiding the list of dependencies
   * @private
   */
  _onToggleHideOk() {
    this.element.querySelectorAll('div.report-details ul.asset-list > li:not(.has-dependencies)')
      .forEach(el => el.classList.toggle('hidden'));
  }

  /**
   * Wrapper around {@link fetch} to include a timeout.
   * @param {RequestInfo} resource
   * @param {RequestInit} [options]
   * @return {Promise<Response>}
   */
  static async FetchWithTimeout(resource, options) {
    let timeout = game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_ASSET_TIMEOUT) ?? 60;
    if (options?.timeout) {
      timeout = options.timeout;
    }
    if (timeout < 0) {
      timeout = 5;
    }
    timeout = timeout * 1000;

    const controller = new AbortController();
    let id;
    if (timeout) {
      id = setTimeout(() => controller.abort(), timeout);
    }

    const response = await fetch(resource, {
      ...options,
      signal: controller.signal,
    });
    if (id) {
      clearTimeout(id);
    }

    return response;
  }

  /**
   * The mode that the Asset Report is operating in.
   */
  static Modes = {
    Scene: 'scene',
    Module: 'module',
    World: 'world',
  };

  /**
   * Sources of assets within the world.
   */
  static Sources = {
    Actor: 'actors',
    Item: 'items',
    JournalEntry: 'journal',
    Macro: 'macros',
    Playlist: 'playlists',
    RollTable: 'tables',
    Scene: 'scenes',
  };

  /**
   * Locations that assets can be.
   */
  static Locations = {
    Unknown: 'unknown',
    ActorImage: 'actor-image',
    ActorTokenImage: 'actor-token-image',
    ActorTokenAttacherTile: 'actor-token-attacher-tile',
    ActorTokenAttacherToken: 'actor-token-attacher-token',
    ActorTokenAttacherDrawingTexture: 'actor-token-attacher-drawing-texture',
    ActorItemImage: 'actor-item-image',
    ActorEffectImage: 'actor-effect-image',
    CardBackImage: 'card-back-image',
    CardFaceImage: 'card-back-image',
    CardsImage: 'cards-image',
    ItemImage: 'item-image',
    ItemEffectImage: 'item-effect-image',
    ItemEmbeddedImage: 'item-embedded-image',
    JournalImage: 'journal-image',
    JournalEmbeddedImage: 'journal-embedded-image',
    JournalMonksEnhancedActorImage: 'journal-monks-enhanced-actor-image',
    JournalMonksEnhancedAudioFile: 'journal-monks-enhanced-audio-file',
    JournalMonksEnhancedItemImage: 'journal-monks-enhanced-item-image',
    JournalMonksEnhancedRewardItemImage: 'journal-monks-enhanced-reward-item-image',
    JournalMonksEnhancedSlideImage: 'journal-monks-enhanced-slide-image',
    JournalMonksEnhancedSlideAudioFile: 'journal-monks-enhanced-slide-audio-file',
    JournalQuickEncounterTileImage: 'journal-quick-encounter-tile-image',
    MacroImage: 'macro-image',
    PlaylistPath: 'playlist-path',
    RollTableImage: 'roll-table-image',
    RollTableResultImage: 'roll-table-result-image',
    SceneBackground: 'scene-background',
    SceneForeground: 'scene-foreground',
    SceneNoteIcon: 'scene-note-icon',
    SceneTileImage: 'scene-tile-image',
    SceneTileActiveImage: 'scene-tile-monks-active-tile-image',
    SceneTileActiveSound: 'scene-tile-monks-active-tile-sound',
    SceneDrawingImage: 'scene-drawing-texture',
    SceneTokenImage: 'scene-token-image',
    SceneTokenEffectIcon: 'scene-token-effect-icon',
    SceneAmbientSound: 'scene-ambient-sound-path',
  };

  /**
   * @typedef {Object} EntityData
   * @property {string} id - The ID of the document entity.
   * @property {string} name - The name of the document entity.
   * @property {string} type - The type of the document entity.
   * @property {string} css - CSS class to apply to links.
   * @property {string} pack - The pack this entity belongs to.
   * @property {AssetDetails[]} assetDetails - Asset details of the document entity.
   * @property {boolean} hasDependencies - Whether the AssetDetails in this EntityData has dependencies on other worlds/modules etc.
   */

  /**
   * @typedef {Object} AssetDetails
   * @property {string} parentID - The id of the document containing the asset.
   * @property {string} parentType - The type of the parent document.
   * @property {string} asset - The asset being checked.
   * @property {Locations} location - The location this asset exists in the world.
   * @property {'core'|'system'|'module'|'world'|'external'|'data'|'custom'|'Unknown'} type - The type of asset this is.
   * @property {string} owner - The module or system this asset belongs to and only useful for these two {@param type}'s.
   * @property {boolean} hasDependency - Whether this asset has a dependency on other worlds/modules etc.
   */

  /**
   * Schedules a given asset's details to be checked
   * @param {string} parentID - The id of the document containing the asset.
   * @param {string} parentType - The type of the parent document.
   * @param {string} asset - The asset being checked.
   * @param {Locations} location - The location this asset exists in the world.
   */
  CheckAsset(parentID, parentType, asset, location) {
    this.toProcess.push((() => {
      /**
       * @type {AssetDetails}
       */
      const details = {
        parentID,
        parentType,
        asset,
        location,
        type: 'Unknown',
        owner: 'Unknown',
        hasDependency: false,
      };

      if (!asset) {
        return details;
      }

      if (!this.assetResolver.has(asset)) {
        this.assetResolver.set(asset, false);
      }

      // Make checks easier
      let _asset = asset.toLowerCase();
      if (_asset.startsWith(`${window.location.origin}/`)) {
        _asset = _asset.replace(`${window.location.origin}/`, '');
      }

      // Check for data URLs, they have no dependencies
      if (_asset.startsWith('data:')) {
        details.type = 'data';

        return details;
      }

      // Check core assets, they have no dependencies
      if (['icons/', 'ui/'].some(a => _asset.startsWith(a))) {
        details.type = 'core';

        return details;
      }

      // Check system assets
      if (_asset.startsWith('systems/')) {
        const system = _asset.split('/')[1];
        details.type = 'system';
        details.owner = system || 'Unknown';
        if (system !== game.system.id) {
          details.hasDependency = true;
        }

        return details;
      }

      // Parse world assets
      if (_asset.startsWith('worlds/')) {
        const world = _asset.split('/')[1];
        details.type = 'world';
        details.owner = world || 'Unknown';
        details.hasDependency = true;

        return details;
      }

      // Check external http[s] urls, list as having dependencies
      if (['http://', 'https://'].some(a => _asset.startsWith(a))) {
        details.type = 'external';
        details.hasDependency = this._webExternal;
        try {
          const url = new URL(asset);
          if (url.origin) {
            details.owner = url.origin;
          }
        } catch (e) {
          // An error means that it should be treated as having a dependency
          details.hasDependency = true;
        }

        return details;
      }

      // Check modules against allowed modules
      if (_asset.startsWith('modules/')) {
        const module = _asset.split('/')[1];
        details.type = 'module';
        details.owner = module || 'Unknown';
        if (!this.allowedModules.includes(module)) {
          details.hasDependency = true;
        }

        return details;
      }

      // Any other location is a custom location so has a dependency
      details.type = 'custom';
      details.owner = 'Unknown';
      details.hasDependency = true;

      return details;
    })());
  }

  /**
   * Gets the contents of `type` for the packs belonging to {@link moduleToCheck}
   * @param {String} type
   * @return {Promise<String[]>}
   */
  async getPackContents(type) {
    const entities = [];
    const modules = this.moduleToCheck.packs.filter(p => p.type === type);
    for (const module of modules) {
      const pack = game.packs.get(`${this.moduleToCheck.id}.${module.name}`);
      if (!pack) {
        continue;
      }
      const contents = await pack.getDocuments();
      entities.push(...contents.filter(s => s.name !== CONSTANTS.CF_TEMP_ENTITY_NAME));
    }

    // Check for entities in an adventure
    for (const module of this.moduleToCheck.packs.filter(p => p.type === 'Adventure')) {
      const pack = game.packs.get(`${this.moduleToCheck.id}.${module.name}`);
      if (!pack) {
        continue;
      }
      for (const adventure of await pack.getDocuments()) {
        if (adventure[AssetReport.Sources[type]]?.size) {
          entities.push(...adventure[AssetReport.Sources[type]].filter(s => s.name !== CONSTANTS.CF_TEMP_ENTITY_NAME));
        }
      }
    }

    return entities;
  }

  /**
   * Parses world Scenes for all of their assets.
   * Sets the {@link EntityData} for the world Scenes, keyed by scene.id
   * @param {Object} scene The scene to parse. Will parse all Scenes if none are provided.
   * @return {Promise<Number>} The number of Scenes checked.
   */
  async ParseSceneAssets(scene) {
    const entities = [];
    if (scene) {
      entities.push(scene);
    } else if (this.moduleToCheck) {
      const contents = await this.getPackContents('Scene');
      entities.push(...contents);
    } else {
      entities.push(...game[AssetReport.Sources.Scene].contents);
    }
    for (let i = 0; i < entities.length; i++) {
      const scene = entities[i];
      let uuid = scene.uuid;
      if (scene.parent?.documentName === 'Adventure' && scene.parent?.uuid) {
        // Utilise the Adventure UUID to support opening the Adventure sheet from the Asset Report
        uuid = scene.parent.uuid;
      }

      /**
       * @type {EntityData}
       */
      const entityData = {
        id: scene.id,
        uuid: uuid,
        name: scene.name,
        type: AssetReport.Sources.Scene,
        css: 'fa-map',
        assetDetails: [],
        hasDependencies: false,
        pack: scene.pack,
      };


      for (const {background, foreground} of SceneImages(scene)) {
        if (background) {
          this.CheckAsset(scene.id, AssetReport.Sources.Scene, background, AssetReport.Locations.SceneBackground);
        }
        if (foreground) {
          this.CheckAsset(scene.id, AssetReport.Sources.Scene, foreground, AssetReport.Locations.SceneForeground);
        }
      }

      const notes = [];
      const tiles = [];
      const drawings = [];
      const tokens = [];
      const sounds = [];

      if (scene.notes?.size) {
        notes.push(...Array.from(scene.notes.values()));
      }
      if (scene.tiles?.size) {
        tiles.push(...Array.from(scene.tiles.values()));
      }
      if (scene.drawings?.size) {
        drawings.push(...Array.from(scene.drawings.values()));
      }
      if (scene.tokens?.size) {
        tokens.push(...Array.from(scene.tokens.values()));
      }
      if (scene.sounds?.size) {
        sounds.push(...Array.from(scene.sounds.values()));
      }

      notes.forEach(note => {
        const icon = note?.texture?.src;
        if (icon) {
          this.CheckAsset(scene.id, AssetReport.Sources.Scene, icon, AssetReport.Locations.SceneNoteIcon);
        }
      });

      tiles.forEach(tile => {
        const img = tile?.texture?.src;
        if (img) {
          this.CheckAsset(scene.id, AssetReport.Sources.Scene, img, AssetReport.Locations.SceneTileImage);
        }

        const activeTileActions = foundry.utils.getProperty(tile, 'flags.monks-active-tiles.actions') || [];
        for (const action of activeTileActions) {
          const audioFile = action.data?.audiofile;
          if (audioFile) {
            this.CheckAsset(scene.id, AssetReport.Sources.Scene, audioFile, AssetReport.Locations.SceneTileActiveSound);
          }
        }

        const activeTileImages = foundry.utils.getProperty(tile, 'flags.monks-active-tiles.files') || [];
        for (const image of activeTileImages) {
          const imagePath = image.name;
          if (imagePath) {
            this.CheckAsset(scene.id, AssetReport.Sources.Scene, imagePath, AssetReport.Locations.SceneTileActiveImage);
          }
        }
      });

      drawings.forEach(drawing => {
        const texture = drawing?.texture;
        if (texture) {
          this.CheckAsset(scene.id, AssetReport.Sources.Scene, texture, AssetReport.Locations.SceneDrawingImage);
        }
      });

      tokens.forEach(token => {
        const img = token?.texture?.src;
        if (img) {
          this.CheckAsset(scene.id, AssetReport.Sources.Scene, img, AssetReport.Locations.SceneTokenImage);
        }
        // The synthetic actor includes the token's own effects
        for (const effect of token?.actor?.effects ?? []) {
          if (effect.img) {
            this.CheckAsset(scene.id, AssetReport.Sources.Scene, effect.img, AssetReport.Locations.SceneTokenEffectIcon);
          }
        }
      });

      sounds.forEach(sound => {
        let path = sound?.path;
        if (path) {
          const flags = sound?.flags;
          if (flags?.bIsStreamed && flags?.streamingApi === 'youtube' && flags?.streamingId) {
            // This is a streaming sound from youtube
            path = `https://www.youtube.com/watch?v=${flags.streamingId}`;
          }
          this.CheckAsset(scene.id, AssetReport.Sources.Scene, path, AssetReport.Locations.SceneAmbientSound);
        }
      });

      this.assetMaps[AssetReport.Sources.Scene].set(entityData.id, entityData);
    }

    return entities.length;
  }

  /**
   * Parses world Actors for all of their assets.
   * Sets the {@link EntityData} for the world Actors, keyed by actor.id
   * @return {Promise<Number>} The number of Actors checked.
   */
  async ParseActorAssets() {
    const entities = [];
    if (this.moduleToCheck) {
      const contents = await this.getPackContents('Actor');
      entities.push(...contents);
    } else {
      entities.push(...game[AssetReport.Sources.Actor].contents);
    }
    for (let i = 0; i < entities.length; i++) {
      const actor = entities[i];
      let uuid = actor.uuid;
      if (actor.parent?.documentName === 'Adventure' && actor.parent?.uuid) {
        // Utilise the Adventure UUID to support opening the Adventure sheet from the Asset Report
        uuid = actor.parent.uuid;
      }

      /**
       * @type {EntityData}
       */
      const entityData = {
        id: actor.id,
        uuid: uuid,
        name: actor.name,
        type: AssetReport.Sources.Actor,
        css: 'fa-user',
        assetDetails: [],
        hasDependencies: false,
        pack: actor.pack,
      };

      if (actor.img) {
        this.CheckAsset(actor.id, AssetReport.Sources.Actor, actor.img, AssetReport.Locations.ActorImage);
      }

      const tokenImage = actor.prototypeToken?.texture?.src;
      if (tokenImage) {
        this.CheckAsset(actor.id, AssetReport.Sources.Actor, tokenImage, AssetReport.Locations.ActorTokenImage);
      }

      const items = [];
      const effects = [];

      if (actor.items?.size) {
        items.push(...Array.from(actor.items.values()));
      }
      if (actor.effects?.size) {
        effects.push(...Array.from(actor.effects.values()));
      }

      items.forEach(item => {
        const img = item?.img;
        if (img) {
          this.CheckAsset(actor.id, AssetReport.Sources.Actor, img, AssetReport.Locations.ActorItemImage);
        }
      });

      effects.forEach(effect => {
        const img = effect?.img;
        if (img) {
          this.CheckAsset(actor.id, AssetReport.Sources.Actor, img, AssetReport.Locations.ActorEffectImage);
        }
      });

      this.assetMaps[AssetReport.Sources.Actor].set(entityData.id, entityData);
    }

    return entities.length;
  }

  /**
   * Parses world Journals for all of their assets.
   * Sets the {@link EntityData} for the world Journals, keyed by journal.id
   * @return {Promise<Number>} The number of Journals checked.
   */
  async ParseJournalAssets() {
    const entities = [];
    if (this.moduleToCheck) {
      const contents = await this.getPackContents('JournalEntry');
      entities.push(...contents);
    } else {
      entities.push(...game[AssetReport.Sources.JournalEntry].contents);
    }
    for (let i = 0; i < entities.length; i++) {
      const journal = entities[i];
      let uuid = journal.uuid;
      if (journal.parent?.documentName === 'Adventure' && journal.parent?.uuid) {
        // Utilise the Adventure UUID to support opening the Adventure sheet from the Asset Report
        uuid = journal.parent.uuid;
      }

      /**
       * @type {EntityData}
       */
      const entityData = {
        id: journal.id,
        uuid: uuid,
        name: journal.name,
        type: AssetReport.Sources.JournalEntry,
        css: 'fa-book-open',
        assetDetails: [],
        hasDependencies: false,
        pack: journal.pack,
      };

      if (journal.img) {
        this.CheckAsset(journal.id, AssetReport.Sources.JournalEntry, journal.img, AssetReport.Locations.JournalImage);
      }

      if (journal.content) {
        const doc = this.domParser.parseFromString(journal.content, 'text/html');
        const images = doc.getElementsByTagName('img');
        for (const image of images) {
          if (image?.src) {
            this.CheckAsset(journal.id, AssetReport.Sources.JournalEntry, image.src, AssetReport.Locations.JournalEmbeddedImage);
          }
        }
      }

      const assetData = await ExtractJournalEntryAssets(journal);
      for (const asset of assetData.assets) {
        this.CheckAsset(journal.id, AssetReport.Sources.JournalEntry, asset.raw, asset.location);
      }

      this.assetMaps[AssetReport.Sources.JournalEntry].set(entityData.id, entityData);
    }

    return entities.length;
  }

  /**
   * Parses world Items for all of their assets.
   * Sets the {@link EntityData} for the world Items, keyed by item.id
   * @return {Promise<Number>} The number of Items checked.
   */
  async ParseItemAssets() {
    const entities = [];
    if (this.moduleToCheck) {
      const contents = await this.getPackContents('Item');
      entities.push(...contents);
    } else {
      entities.push(...game[AssetReport.Sources.Item].contents);
    }
    for (let i = 0; i < entities.length; i++) {
      const item = entities[i];
      let uuid = item.uuid;
      if (item.parent?.documentName === 'Adventure' && item.parent?.uuid) {
        // Utilise the Adventure UUID to support opening the Adventure sheet from the Asset Report
        uuid = item.parent.uuid;
      }

      /**
       * @type {EntityData}
       */
      const entityData = {
        id: item.id,
        uuid: uuid,
        name: item.name,
        type: AssetReport.Sources.Item,
        css: 'fa-suitcase',
        assetDetails: [],
        hasDependencies: false,
        pack: item.pack,
      };

      if (item.img) {
        this.CheckAsset(item.id, AssetReport.Sources.Item, item.img, AssetReport.Locations.ItemImage);
      }

      const effects = [];
      if (item.effects?.size) {
        effects.push(...Array.from(item.effects.values()));
      }

      effects.forEach(effect => {
        const icon = effect?.img;
        if (icon) {
          this.CheckAsset(item.id, AssetReport.Sources.Item, icon, AssetReport.Locations.ItemEffectImage);
        }
      });

      const itemDescription = item?.description?.value;
      if (itemDescription) {
        const doc = this.domParser.parseFromString(itemDescription, 'text/html');
        const images = doc.getElementsByTagName('img');
        for (const image of images) {
          if (image?.src) {
            this.CheckAsset(item.id, AssetReport.Sources.Item, image.src, AssetReport.Locations.ItemEmbeddedImage);
          }
        }
      }

      this.assetMaps[AssetReport.Sources.Item].set(entityData.id, entityData);
    }

    return entities.length;
  }

  /**
   * Parses world Playlists for all of their assets.
   * Sets the {@link EntityData} for the world Playlists, keyed by playlist.id
   * @return {Promise<Number>} The number of Playlists checked.
   */
  async ParsePlaylistAssets() {
    const entities = [];
    if (this.moduleToCheck) {
      const contents = await this.getPackContents('Playlist');
      entities.push(...contents);
    } else {
      entities.push(...game[AssetReport.Sources.Playlist].contents);
    }
    for (let i = 0; i < entities.length; i++) {
      const playlist = entities[i];
      let uuid = playlist.uuid;
      if (playlist.parent?.documentName === 'Adventure' && playlist.parent?.uuid) {
        // Utilise the Adventure UUID to support opening the Adventure sheet from the Asset Report
        uuid = playlist.parent.uuid;
      }

      /**
       * @type {EntityData}
       */
      const entityData = {
        id: playlist.id,
        uuid: uuid,
        name: playlist.name,
        type: AssetReport.Sources.Playlist,
        css: 'fa-music',
        assetDetails: [],
        hasDependencies: false,
        pack: playlist.pack,
      };

      const sounds = [];

      if (playlist.sounds?.size) {
        sounds.push(...Array.from(playlist.sounds.values()));
      }

      sounds.forEach(sound => {
        let path = sound?.path;
        if (path) {
          const flags = sound?.flags;
          if (flags?.bIsStreamed && flags?.streamingApi === 'youtube' && flags?.streamingId) {
            // This is a streaming sound from youtube
            path = `https://www.youtube.com/watch?v=${flags.streamingId}`;
          }
          this.CheckAsset(playlist.id, AssetReport.Sources.Playlist, path, AssetReport.Locations.PlaylistPath);
        }
      });

      this.assetMaps[AssetReport.Sources.Playlist].set(entityData.id, entityData);
    }

    return entities.length;
  }

  /**
   * Parses world Macros for all of their assets.
   * Sets the {@link EntityData} for the world Macros, keyed by macro.id
   * @return {Promise<Number>} The number of Macros checked.
   */
  async ParseMacroAssets() {
    const entities = [];
    if (this.moduleToCheck) {
      const contents = await this.getPackContents('Macro');
      entities.push(...contents);
    } else {
      entities.push(...game[AssetReport.Sources.Macro].contents);
    }
    for (let i = 0; i < entities.length; i++) {
      const macro = entities[i];
      let uuid = macro.uuid;
      if (macro.parent?.documentName === 'Adventure' && macro.parent?.uuid) {
        // Utilise the Adventure UUID to support opening the Adventure sheet from the Asset Report
        uuid = macro.parent.uuid;
      }

      /**
       * @type {EntityData}
       */
      const entityData = {
        id: macro.id,
        uuid: uuid,
        name: macro.name,
        type: AssetReport.Sources.Macro,
        css: 'fa-terminal',
        assetDetails: [],
        hasDependencies: false,
        pack: macro.pack,
      };

      if (macro.img) {
        this.CheckAsset(macro.id, AssetReport.Sources.Macro, macro.img, AssetReport.Locations.MacroImage);
      }

      this.assetMaps[AssetReport.Sources.Macro].set(entityData.id, entityData);
    }

    return entities.length;
  }

  /**
   * Parses world RollTables for all of their assets.
   * Sets the {@link EntityData} for the world RollTables, keyed by table.id
   * @return {Promise<Number>} The number of RollTables checked.
   */
  async ParseRollTableAssets() {
    const entities = [];
    if (this.moduleToCheck) {
      const contents = await this.getPackContents('RollTable');
      entities.push(...contents);
    } else {
      entities.push(...game[AssetReport.Sources.RollTable].contents);
    }
    for (let i = 0; i < entities.length; i++) {
      const table = entities[i];
      let uuid = table.uuid;
      if (table.parent?.documentName === 'Adventure' && table.parent?.uuid) {
        // Utilise the Adventure UUID to support opening the Adventure sheet from the Asset Report
        uuid = table.parent.uuid;
      }

      /**
       * @type {EntityData}
       */
      const entityData = {
        id: table.id,
        uuid: uuid,
        name: table.name,
        type: AssetReport.Sources.RollTable,
        css: 'fa-th-list',
        assetDetails: [],
        hasDependencies: false,
        pack: table.pack,
      };

      if (table.img) {
        this.CheckAsset(table.id, AssetReport.Sources.RollTable, table.img, AssetReport.Locations.RollTableImage);
      }

      const results = [];

      if (table.results?.size) {
        results.push(...Array.from(table.results.values()));
      }

      results.forEach(tableResult => {
        const img = tableResult?.img;
        if (img) {
          this.CheckAsset(table.id, AssetReport.Sources.RollTable, img, AssetReport.Locations.RollTableResultImage);
        }
      });

      this.assetMaps[AssetReport.Sources.RollTable].set(entityData.id, entityData);
    }

    return entities.length;
  }

}
