import { CONSTANTS } from '../constants.js';
import { FileExists, UploadFile } from '../assets/file.js';
import { ResolvePath } from '../export-import/related/related-data.js';
import { ActorDataLocations } from '../export-import/related/actor.js';
import { ItemDataLocations } from '../export-import/related/item.js';
import { JournalDataLocations } from '../export-import/related/journals.js';

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;
const TextEditorImpl = foundry.applications.ux?.TextEditor?.implementation ?? TextEditor;
const ForcedDeletion = foundry.data.operators?.ForcedDeletion;
const deletion = key => ForcedDeletion ? [key, new ForcedDeletion()] : [`-=${key}`, null];

export default class AdventureConverter extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(object = {}, options = {}) {
    super(options);
    this.object = object;
  }

  /** @inheritDoc */
  static DEFAULT_OPTIONS = {
    id: 'sp-adventure-converter',
    tag: 'form',
    classes: ['sheet', 'adventure', 'scene-packer', 'adventure-converter'],
    window: { title: 'SCENE-PACKER.adventure-converter.name', resizable: true },
    position: { width: 890, height: 730 },
    form: { handler: AdventureConverter.#onSubmit, submitOnChange: true },
    actions: {
      recommendJson: AdventureConverter.prototype._onRecommendModuleJSON,
    },
  };

  /** @inheritDoc */
  static PARTS = {
    form: { template: 'modules/scene-packer/templates/adventure-converter/adventure-converter.html', scrollable: [''] },
  };

  /** @inheritDoc */
  async _prepareContext() {
    const instances = Object.values(ScenePacker.instances);
    instances.unshift({
      moduleName: '',
      adventureName: '',
    });
    const hasInstances = instances.length > 1;
    const module = game.modules.get(this.object?.adventureModule);
    const hasAdventureCapabilities = !!(module?.packs?.find(p => p.type === Adventure.name));
    const canConvert = hasInstances && hasAdventureCapabilities;
    const welcomeJournalLink = this.object?.welcomeJournal ?
      `@UUID[${this.object.welcomeJournal.uuid}]{${this.object.welcomeJournal.name}}` :
      '';

    return {
        object: this.object,
        instances,
        hasInstances,
        contents: this._getContentList(),
        module,
        hasAdventureCapabilities,
        canConvert,
        selectedInstance: ScenePacker.instances[this.object?.adventureModule],
        welcomeJournalDescription: await TextEditorImpl.enrichHTML(
          game.i18n.format('SCENE-PACKER.adventure-converter.welcome-journal-description', { link: welcomeJournalLink }),
          { async: true },
        ),
      };
  }

  /**
   * Prepare a list of content types provided by this adventure.
   * @returns {{icon: string, label: string, count: number}[]}
   * @protected
   */
  _getContentList() {
    const moduleName = this.object?.adventureModule;
    const packs = game.modules.get(moduleName)?.packs;
    if (!packs?.size) {
      return [];
    }

    return Object.entries(Adventure.contentFields)
      .reduce((arr, [field, cls]) => {
        const count = packs.filter(p => p.type === cls.documentName)
          .reduce((c, p) => {
            const pCount = game.packs.get(`${moduleName}.${p.name}`)
              ?.index
              ?.filter(d => d.name !== CONSTANTS.CF_TEMP_ENTITY_NAME)?.length || 0;
            return c + pCount;
          }, 0);
        if (!count) {
          return arr;
        }
        arr.push({
          icon: CONFIG[cls.documentName].sidebarIcon,
          label: game.i18n.localize(count > 1 ? cls.metadata.labelPlural : cls.metadata.label),
          count,
        });
        return arr;
      }, []);
  }

  static async #onSubmit(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);

    if (!Object.keys(data).length) {
      return;

    }
    if (data.adventureModule && data.adventureModule !== this.object?.adventureModule) {
      data.description = game.modules.get(data.adventureModule)?.description;
    }

    foundry.utils.mergeObject(this.object, data);

    if (event.type === 'submit') {
      const sourcePacks = Array.from(game.modules.get(this.object.adventureModule)
        ?.packs
        .filter(p => p.type !== Adventure.name)
        .map(p => p.name) || []);
      AdventureConverter.Process({
        moduleName: this.object.adventureModule,
        targetPack: 'adventure',
        bannerCaption: this.object.caption,
        bannerImage: this.object.img,
        description: this.object.description,
        sourcePacks,
      })
        .then((adventure) => {
          // The exporter is a V2 sheet from v13, which takes its document in the options.
          const Exporter = CONFIG.Adventure.exporterClass;
          const exporter = game.release.generation >= 13 ? new Exporter({document: adventure}) : new Exporter(adventure);
          exporter.render(true);
          // TODO add next steps dialog - remove existing packs
          // TODO Add adventure hooks
        });

    }
  }

  /** @inheritDoc */
  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    this.element.addEventListener('dragover', event => event.preventDefault());
    this.element.addEventListener('drop', this._onDrop.bind(this));
  }

  async _onDrop(event) {
    const target = event.target;
    const data = TextEditorImpl.getDragEventData(event);
    const cls = CONFIG[data?.type]?.documentClass;
    if (target.id === 'welcome-journal' && data.type === CONFIG.JournalEntry.documentClass.name) {
      const document = await cls.fromDropData(data);
      await this.addWelcomeJournal(document);
    }
  }

  /**
   * Adds the given journal entry as the welcome journal for the adventure.
   * @param {JournalEntry} document The JournalEntry to add as the welcome journal.
   * @param {boolean} [displayErrors=true] Whether any error notifications should be permanently displayed.
   */
  async addWelcomeJournal(document, displayErrors = true) {
    if (document.pack) {
      if (game.packs.get(document.pack)?.metadata?.packageName !== this.object.adventureModule) {
        return ui.notifications.error(
          game.i18n.localize('SCENE-PACKER.adventure-converter.error-journal-wrong-pack'),
          { permanent: displayErrors },
        );
      }
      this.object.welcomeJournal = document;

      return this.render();
    }

    const instance = ScenePacker.instances[this.object.adventureModule];
    if (!instance) {
      return ui.notifications.error(
        game.i18n.format('SCENE-PACKER.adventure-converter.error-journal-not-found', { name: document.name }),
        { permanent: displayErrors },
      );
    }
    const compendiumDocument = await instance.FindJournalInCompendiums(document, instance.getSearchPacksForType(document.documentName));
    if (!compendiumDocument) {
      return ui.notifications.error(
        game.i18n.format('SCENE-PACKER.adventure-converter.error-journal-not-found', { name: document.name }),
        { permanent: displayErrors },
      );
    }

    this.object.welcomeJournal = compendiumDocument;

    return this.render();
  }

  /**
   * Finds the Welcome Journal for the adventure.
   * @returns {Promise<JournalEntry[]>}
   */
  async _findWelcomeJournal() {
    const documents = [];
    const instance = ScenePacker.instances[this.object.adventureModule];
    if (!instance || !instance.welcomeJournal) {
      return documents;
    }

    for (const journalPack of (instance.packs?.journals || [])) {
      const pack = game.packs.get(journalPack);
      if (!pack) {
        continue;
      }
      for (const index of pack.index.filter(j => j.name === instance.welcomeJournal)) {
        documents.push(await pack.getDocument(index._id));
      }
    }

    return documents;
  }

  /** @inheritDoc */
  async _onChangeForm(formConfig, event) {
    super._onChangeForm(formConfig, event);
    let needsRender = false;
    const {
      id,
      value,
    } = event.target;
    if (id === 'adventure-module') {
      // Populate fields based on the adventure module being chosen
      this.object.welcomeJournal = null;
      const welcomeJournals = await this._findWelcomeJournal();
      if (welcomeJournals.length === 1) {
        this.object.welcomeJournal = welcomeJournals[0];
      }
      needsRender = true;
    }

    if (id === 'welcome-journal') {
      const document = game.journal.get(value);
      if (document) {
        await this.addWelcomeJournal(document);
      } else {
        this.object.welcomeJournal = null;
        needsRender = true;
      }
    }

    if (needsRender) {
      this.render();
    }
  }

  /**
   * Displays the recommended module JSON and steps to make it compatible.
   * @param {Event} event
   */
  _onRecommendModuleJSON(event) {
    event.preventDefault();
    event.stopPropagation();

    AdventureConverter.RecommendModuleManifestUpdates(this.object?.adventureModule)
      .then((manifest) => {
        const modulePath = `modules/${this.object.adventureModule}/module.json`;
        let content = `<p>${game.i18n.format('SCENE-PACKER.adventure-converter.manifest-upgrade-detail-1', { module: modulePath })}</p>`;
        content += `<ul><li>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-detail-2')}</li>`;
        content += `<li>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-detail-3')}</li>`;
        content += `<li>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-detail-4')}</li>`;
        content += '</ul>';
        content += '<hr>';
        content += `<p class="notification warning">${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-next-steps')}</p>`;
        content += `<ol><li>${game.i18n.format('SCENE-PACKER.adventure-converter.manifest-upgrade-next-steps-1', { module: modulePath })}</li>`;
        content += `<li>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-next-steps-2')}</li>`;
        content += `<li>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-next-steps-3')}</li>`;
        content += `<li>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-next-steps-4')}</li>`;
        content += `<li>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-next-steps-5')}</li>`;
        content += '</ol>';
        content += `<textarea rows="20">${JSON.stringify(manifest, null, 2)}</textarea>`;
        content += `<p>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-automated-steps')}</p>`;
        content += `<ul><li><code>packs/adventure.db</code></li>`;
        content += '<hr>';
        new DialogV2({
          window: {title: modulePath},
          position: {width: 640},
          content,
          buttons: [
            {
              action: 'ok',
              icon: 'fas fa-check',
              label: 'SCENE-PACKER.adventure-converter.manifest-upgrade-ok',
              default: true,
              callback: () => {
                this.close();
              },
            },
          ],
        }).render({force: true});
      })
      .catch((err) => {
        ui.notifications.error(game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-error'), { permanent: true });
        console.error(err);
      });
  }

  /**
   * Processes the adventure conversion. The Adventure itself still needs to be saved to the compendium.
   * @param {object} options
   * @param {string} options.moduleName
   * @param {string} options.targetPack
   * @param {string[]} options.sourcePacks
   * @param {string} [options.bannerImage]
   * @param {string} [options.bannerCaption]
   * @param {string} [options.description]
   * @param {JournalEntry} [options.welcomeJournal]
   * @returns {Promise<Adventure>}
   */
  static async Process(options = {}) {
    if (!options.moduleName) {
      throw new Error(`Adventure Converter | ${game.i18n.localize('SCENE-PACKER.adventure-converter.process-error-no-module')}`);
    }
    if (!options.targetPack) {
      throw new Error(`Adventure Converter | ${game.i18n.localize('SCENE-PACKER.adventure-converter.process-error-no-target')}`);
    }
    if (!options.sourcePacks || !options.sourcePacks.length) {
      throw new Error(`Adventure Converter | ${game.i18n.localize('SCENE-PACKER.adventure-converter.process-error-no-source')}`);
    }

    // TODO Validate provided options and assets

    const instance = ScenePacker.instances[options.moduleName];
    if (!instance) {
      throw new Error(`Adventure Converter | ${game.i18n.format('SCENE-PACKER.adventure-converter.process-error-no-instance', {
        moduleName: options.moduleName,
      })}`);
    }

    const module = game.modules.get(options.moduleName);
    if (!module) {
      throw new Error(`Adventure Converter | ${game.i18n.format('SCENE-PACKER.adventure-converter.process-error-no-module-found', {
        moduleName: options.moduleName,
      })}`);
    }

    const pack = game.packs.get(`${options.moduleName}.${options.targetPack}`);
    if (!pack) {
      throw new Error(`Adventure Converter | ${game.i18n.format('SCENE-PACKER.adventure-converter.process-error-no-pack-found', {
        packName: options.targetPack,
        moduleName: options.moduleName,
      })}`);
    }
    if (pack.locked) {
      await pack.configure({ locked: false });
    }

    const adventureData = { name: instance.adventureName };
    if (options.bannerImage) {
      adventureData.img = options.bannerImage;
    }
    if (options.bannerCaption) {
      adventureData.caption = options.bannerCaption;
    }
    if (options.description) {
      adventureData.description = options.description;
    }

    /** @type {string[]} */
    const packCodes = [];
    /** @type {ClientDocument[]} */
    const documents = [];
    for (const pack of module.packs.filter(p => p.type !== Adventure.name)
      .map(p => p.name)) {
      const packCode = `${options.moduleName}.${pack}`;
      const packData = await game.packs.get(packCode)
        ?.getDocuments();
      if (packData) {
        packCodes.push(packCode);
        // TODO Unpack and relink all of the documents together
        documents.push(...packData);
      }
    }
    const folderMap = await AdventureConverter.ExtractFolders(documents, packCodes);

    adventureData[Folder.collectionName] = [];
    for (const mappedFolders of Object.values(folderMap)) {
      adventureData[Folder.collectionName].push(...Array.from(mappedFolders.values())
        .map(f => f.toObject()));
    }

    for (const document of documents) {
      if (document.name === CONSTANTS.CF_TEMP_ENTITY_NAME) {
        // Don't add Compendium Folder entities to the pack, they've already been converted into folders above.
        continue;
      }

      if (!adventureData[document.collectionName]) {
        adventureData[document.collectionName] = [];
      }
      let tempDocument = await document.constructor.create(
        document.toObject(),
        { temporary: true },
      );

      let searchPaths = [];
      switch (document.collection.documentName) {
        case Actor.documentName:
          searchPaths = ActorDataLocations;
          break;
        case Item.documentName:
          searchPaths = ItemDataLocations;
          break;
        case JournalEntry.documentName:
          searchPaths = JournalDataLocations;
          // TODO Support Quick Encounters
          break;
        case RollTable.documentName:
          // TODO Support roll tables
          break;
        case Scene.documentName:
          // TODO Support scenes
          // TODO Support Active Tiles
          break;
      }
      if (searchPaths.length) {
        const [content, replaced] = await AdventureConverter.ReplaceDocumentLinksWithLocal(tempDocument, searchPaths);
        if (replaced) {
          tempDocument = content;
        }
      }

      const cfPath = tempDocument?.flags?.cf?.path;
      let needsFallbackFolder = true;
      if (cfPath) {
        // Assign the folder to the document
        const folderMapElement = folderMap[tempDocument.documentName];
        const folder = folderMapElement?.get(cfPath);
        if (folder) {
          tempDocument.updateSource({
            folder: folder.id,
          });
          needsFallbackFolder = false;
        }
      }

      if (needsFallbackFolder) {
        // Fallback to the root folder
        const folderMapElement = folderMap[tempDocument.documentName];
        const folder = folderMapElement?.get(instance.adventureName);
        if (folder) {
          tempDocument.updateSource({
            folder: folder.id,
          });
        } else {
          // Create a new folder
          const folder = await Folder.create({
              _id: foundry.utils.randomID(16),
              name: instance.adventureName,
              type: tempDocument.documentName,
            },
            {
              temporary: true,
            });
          folderMapElement?.set(instance.adventureName, folder);
          tempDocument.updateSource({
            folder: folder.id,
          });
        }
      }

      if (tempDocument.flags && tempDocument.flags['scene-packer']) {
        // Remove Scene Packer flags that would trigger unpacking on launch
        tempDocument.updateSource({
          flags: {
            ['scene-packer']: Object.fromEntries([
              CONSTANTS.FLAGS_JOURNALS,
              CONSTANTS.FLAGS_MACROS,
              CONSTANTS.FLAGS_PACKED_VERSION,
              CONSTANTS.FLAGS_PLAYLIST,
              CONSTANTS.FLAGS_SCENE_JOURNAL,
              CONSTANTS.FLAGS_SCENE_POSITION,
              CONSTANTS.FLAGS_SOURCE_MODULE,
              CONSTANTS.FLAGS_TILES,
              CONSTANTS.FLAGS_TOKENS,
            ].map(deletion)),
          },
        });
      }
      adventureData[tempDocument.collectionName].push(tempDocument.toObject());
    }

    // Display the adventure compendium
    await pack.render(true);

    const adventure = new Adventure(adventureData, { pack: pack.collection });
    await adventure.constructor.createDocuments([adventureData], {
      pack: pack.collection,
      keepId: true,
      keepEmbeddedIds: true
    });
    return adventure;
  }

  /**
   * Replace all document UUID links with local links
   *   e.g. @[Compendium.foo.bar#baz]{Bill} -> @[Actor.bar#baz]{Bill}
   * @param {ClientDocumentMixin} document
   * @param {string[]} searchPaths
   * @returns {Promise<(object|boolean)[]>}
   */
  static async ReplaceDocumentLinksWithLocal(document, searchPaths) {
    let replaced = false;

    if (!searchPaths.length) {
      return [document, replaced];
    }

    const documentData = document.toObject();

    const replaceContent = async (content) => {
      const rsp = {
        content,
        replaced: false,
      };
      if (typeof content !== 'string') {
        return rsp;
      }
      for (const match of content.matchAll(CONSTANTS.LINK_REGEX)) {
        const oldTarget = match[0];
        let [type, target, hash, name] = match.slice(1, 5);
        let id = target.split('.')
          .pop();
        let doc;
        try {
          doc = await fromUuid(`${type}.${target}`);
        } catch (e) {
          console.warn(`Could not find ${type}.${target}`, match);
          continue;
        }
        if (!doc) {
          continue;
        }
        let newTarget = `@${doc.documentName}[${id}`;
        if (hash) {
          newTarget += `#${hash}`;
        }
        newTarget += `]{${name}}`;
        console.log(`Replacing ${oldTarget} with ${newTarget}`);
        rsp.content = rsp.content.replace(oldTarget, newTarget);
        rsp.replaced = true;
      }
      return rsp;
    };

    for (const path of searchPaths) {
      let needsUpdate = false;

      if (document.collection.documentName === JournalEntry.documentName && path === 'pages') {
        // Journals have an array of pages
        for (const page of (document.pages ?? []).filter(page => page.type === 'text')) {
          if (page.text.content) {
            const rsp = await replaceContent(page.text.content);
            if (rsp.replaced) {
              console.log(`Updating ${document.collection.documentName} "${document.name}" ${page.name}`);
              page.updateSource({ 'text.content': rsp.content });
              replaced = true;
            }
          }
          if (page.text.markdown) {
            const rsp = await replaceContent(page.text.markdown);
            if (rsp.replaced) {
              console.log(`Updating ${document.collection.documentName} "${document.name}" ${page.name}`);
              page.updateSource({ 'text.markdown': rsp.content });
              replaced = true;
            }
          }
        }
        continue;
      }

      try {
        let content = ResolvePath(path, documentData);
        const rsp = await replaceContent(content, needsUpdate);
        if (rsp.replaced) {
          content = rsp.content;
          replaced = true;
          needsUpdate = true;
        }

        if (needsUpdate) {
          console.log(`Updating ${document.collection.documentName} "${document.name}" ${path}`);
          document.updateSource({
            [path]: content,
          });
        }
      } catch (e) {
        // Ignore errors, just continue to the next path.
      }
    }

    return [document, replaced];
  }

  /**
   * Extracts folders from the provided documents.
   * @param {ClientDocument[]} documents The documents to extract folder data from. Utilises Compendium Folders data and Scene Packer data to build the list.
   * @param {string[]} [packCodes] The pack codes the documents come from. Used by Compendium Folders to load the folder structure if available.
   * @returns {Promise<Object.<string, Map<string, Folder>>[]>}
   */
  static async ExtractFolders(documents, packCodes) {
    documents.sort(AdventureConverter.SortByPaths);

    const folderMapByType = {};
    for (const type of CONST.FOLDER_DOCUMENT_TYPES) {
      folderMapByType[type] = new Map();
    }

    for (const document of documents) {
      const cfPath = document?.flags?.cf?.path;
      if (!cfPath) {
        continue;
      }

      const cfColor = document?.flags?.cf?.color;
      let cfSorting = document?.flags?.cf?.sorting;
      const cfSort = document?.flags?.cf?.sort ?? document.sort ?? 0;
      if (cfSort && !cfSorting) {
        // This document has a sort value, so it implies manual folder sorting
        cfSorting = 'm';
      }

      const folderMap = folderMapByType[document.documentName];

      const pathParts = cfPath.split(CONSTANTS.CF_SEPARATOR);
      for (let j = 0; j < pathParts.length; j++) {
        const pathPart = pathParts[j];
        if (folderMap.has(pathPart)) {
          continue;
        }
        let parent = null;
        if (j > 0) {
          // Not the first folder in the path, find the parent.
          let parentPart = pathParts[j - 1];
          if (parentPart && folderMap.has(parentPart)) {
            parent = folderMap.get(parentPart);
          }
        }
        // Need to create the folder.
        const folder = await Folder.create({
            _id: foundry.utils.randomID(16),
            name: pathPart,
            type: document.documentName,
            parent: parent?.id || null,
            folder: parent?.id || null,
            color: cfColor || null,
            sorting: cfSorting,
            sort: cfSort,
          },
          {
            temporary: true,
          });
        folderMap.set(cfPath, folder);
      }
    }

    return folderMapByType;
  }

  static SortByPaths(e1, e2) {
    const cfPath1 = e1.flags?.cf?.path;
    const cfPath2 = e2.flags?.cf?.path;
    const e1Name = e1.name;
    const e2Name = e2.name;
    const e1Sort = e1.sort ?? 0;
    const e2Sort = e2.sort ?? 0;

    if (!cfPath1 && !cfPath2) {
      // Neither have CF data, use the sort order
      return e1Sort - e2Sort;
    }
    if (cfPath1 && !cfPath2) {
      // Sort e1 first as it has CF data
      return -1;
    }
    if (!cfPath1 && cfPath2) {
      // Sort e2 first as it has CF data
      return 1;
    }
    if (e1Name === CONSTANTS.CF_TEMP_ENTITY_NAME && e2Name !== CONSTANTS.CF_TEMP_ENTITY_NAME) {
      // Sort e1 first as it is a CF temp folder entity
      return -1;
    }
    if (e1Name !== CONSTANTS.CF_TEMP_ENTITY_NAME && e2Name === CONSTANTS.CF_TEMP_ENTITY_NAME) {
      // Sort e2 first as it is a CF temp folder entity
      return 1;
    }

    const e1Segments = cfPath1.split(CONSTANTS.CF_SEPARATOR);
    const e2Segments = cfPath2.split(CONSTANTS.CF_SEPARATOR);
    if (e1Segments.length === e2Segments.length) {
      // Both at the same depth, use the sort order
      return e1Sort - e2Sort;
    }
    if (e1Segments.length < e2Segments.length) {
      // Sort e1 first as it has fewer segments
      return -1;
    }
    // Sort e2 first as it has fewer segments
    return 1;
  }

  /**
   * Recommends updates to the given module's manifest.
   * @param {string} moduleName The name of the module to recommend manifest updates for.
   * @returns {Promise<Module>} The updated module Manifest.
   */
  static async RecommendModuleManifestUpdates(moduleName) {
    if (!game.modules.get(moduleName)) {
      throw new Error(
        game.i18n.format('SCENE-PACKER.adventure-converter.manifest-upgrade-module-not-found', { name: moduleName }),
      );
    }
    const module = game.modules.get(moduleName).clone();

    let label = module.title;
    if (module.packs?.size) {
      // Suggest a label if all the other packs have the same labels.
      const labels = new Set(Array.from(module.packs)
        .map(p => p.label));
      if (labels.size === 1) {
        label = labels.first();
      }
    }

    let content = `<p>${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-prompt-message')}</p>`;
    content += `<div class="form-group"><label for="label">${game.i18n.localize('SCENE-PACKER.adventure-converter.manifest-upgrade-prompt-label')}</label>`;
    content += `<div class="form-fields"><input id="label" name="label" type="text" value="${label}"></div></div><hr>`;

    label = await DialogV2.prompt({
      window: {title: 'SCENE-PACKER.adventure-converter.manifest-upgrade-prompt-title'},
      content,
      ok: {
        label: 'SCENE-PACKER.adventure-converter.manifest-upgrade-prompt-button',
        callback: (event, button) => button.form.elements.label.value,
      },
      rejectClose: false,
    });

    // Ensure that the paths remain relative to the module.
    const esmodules = Array.from(module.esmodules).map(m => AdventureConverter.RelativePath(moduleName, m));
    const scripts = Array.from(module.scripts).map(m => AdventureConverter.RelativePath(moduleName, m));
    const languages = Array.from(module.languages).map(m => {
      const path = AdventureConverter.RelativePath(moduleName, m.path);
      return {
        ...m,
        path,
      }
    });
    const packs = Array.from(module.packs).map(m => {
      const path = AdventureConverter.RelativePath(moduleName, m.path);
      return {
        ...m,
        path,
      }
    });
    packs.push({
      label,
      name: 'adventure',
      path: 'packs/adventure.db',
      type: 'Adventure',
      system: game.system.id,
    });

    await module.updateSource({
      languages,
      esmodules,
      scripts,
      packs,
    });

    const manifest = (foundry.packages?.Module ?? Module).migrateData(module);

    if (manifest.compatibility?.minimum && !foundry.utils.isNewerVersion(manifest.compatibility.minimum, 10)) {
      manifest.updateSource({ 'compatibility.minimum': 10 });
    }
    if (manifest.compatibility?.verified && !foundry.utils.isNewerVersion(manifest.compatibility.verified, 10)) {
      manifest.updateSource({ 'compatibility.verified': 10 });
    }
    if (manifest.compatibility?.maximum && !foundry.utils.isNewerVersion(manifest.compatibility.maximum, 10)) {
      manifest.updateSource({ 'compatibility.maximum': 10 });
    }

    return manifest;
  }

  static RelativePath(moduleName, path) {
    return path.replace(new RegExp(`^/?modules/${moduleName}/`, 'i'), '');
  }
}
