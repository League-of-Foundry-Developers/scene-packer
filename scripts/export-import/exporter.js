import { CONSTANTS } from '../constants.js';
import ExporterProgress from './exporter-progress.js';
import { ExporterTemplate } from './exporter-template.js';

const { ApplicationV2, DialogV2, HandlebarsApplicationMixin } = foundry.applications.api;
const SearchFilterImpl = foundry.applications.ux?.SearchFilter ?? SearchFilter;
const renderTemplate = foundry.applications.handlebars?.renderTemplate ?? globalThis.renderTemplate;

export default class Exporter extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(options = {}) {
    super(options);

    // TODO Support updating an "existing" export in a nice way

    this.Scene = this.initialize('Scene');
    this.Actor = this.initialize('Actor');
    this.Item = this.initialize('Item');
    this.JournalEntry = this.initialize('JournalEntry');
    this.RollTable = this.initialize('RollTable');
    this.Cards = this.initialize('Cards');
    this.Playlist = this.initialize('Playlist');
    this.Macro = this.initialize('Macro');
    this.selected = [];
    this.complete = false;

    this.adventureCategoryOptions = [
      {key: 'one-shot', label: 'SCENE-PACKER.exporter.options.adventure-category-one-shot'},
      {key: 'short-campaign', label: 'SCENE-PACKER.exporter.options.adventure-category-short-campaign'},
      {key: 'long-campaign', label: 'SCENE-PACKER.exporter.options.adventure-category-long-campaign'},
      {key: 'prefab', label: 'SCENE-PACKER.exporter.options.adventure-category-prefab'},
      {key: 'supplement', label: 'SCENE-PACKER.exporter.options.adventure-category-supplement'},
    ];

    const adventureThemeSuggestions = [
      {key: 'dungeon', label: 'SCENE-PACKER.exporter.options.adventure-themes.dungeon'},
      {key: 'wilderness', label: 'SCENE-PACKER.exporter.options.adventure-themes.wilderness'},
      {key: 'town', label: 'SCENE-PACKER.exporter.options.adventure-themes.town'},
      {key: 'city', label: 'SCENE-PACKER.exporter.options.adventure-themes.city'},
      {key: 'forest', label: 'SCENE-PACKER.exporter.options.adventure-themes.forest'},
      {key: 'stronghold', label: 'SCENE-PACKER.exporter.options.adventure-themes.stronghold'},
      {key: 'cave', label: 'SCENE-PACKER.exporter.options.adventure-themes.cave'},
      {key: 'mountain', label: 'SCENE-PACKER.exporter.options.adventure-themes.mountain'},
      {key: 'ruins', label: 'SCENE-PACKER.exporter.options.adventure-themes.ruins'},
      {key: 'temple', label: 'SCENE-PACKER.exporter.options.adventure-themes.temple'},
      {key: 'mansion', label: 'SCENE-PACKER.exporter.options.adventure-themes.mansion'},
      {key: 'swamp', label: 'SCENE-PACKER.exporter.options.adventure-themes.swamp'},
      {key: 'ship', label: 'SCENE-PACKER.exporter.options.adventure-themes.ship'},
      {key: 'island', label: 'SCENE-PACKER.exporter.options.adventure-themes.island'},
      {key: 'desert', label: 'SCENE-PACKER.exporter.options.adventure-themes.desert'},
      {key: 'underdark', label: 'SCENE-PACKER.exporter.options.adventure-themes.underdark'},
      {key: 'sewer', label: 'SCENE-PACKER.exporter.options.adventure-themes.sewer'},
      {key: 'feywild', label: 'SCENE-PACKER.exporter.options.adventure-themes.feywild'},
      {key: 'abyss', label: 'SCENE-PACKER.exporter.options.adventure-themes.abyss'},
      {key: 'horror', label: 'SCENE-PACKER.exporter.options.adventure-themes.horror'},
      {key: 'mystery', label: 'SCENE-PACKER.exporter.options.adventure-themes.mystery'},
      {key: 'snow', label: 'SCENE-PACKER.exporter.options.adventure-themes.snow'},
      {key: 'mega-dungeon', label: 'SCENE-PACKER.exporter.options.adventure-themes.mega-dungeon'},
      {key: 'shadowfell', label: 'SCENE-PACKER.exporter.options.adventure-themes.shadowfell'},
      {key: 'air', label: 'SCENE-PACKER.exporter.options.adventure-themes.air'},
      {key: 'heist', label: 'SCENE-PACKER.exporter.options.adventure-themes.heist'},
    ];
    this.adventureThemeSuggestions = new Set();
    const themeSuggestions = game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_THEMES);
    for (const themeSuggestion of themeSuggestions) {
      const theme = themeSuggestion.toLowerCase().trim();
      if (theme && !Array.from(this.adventureThemeSuggestions).find(t => t.key === theme)) {
        this.adventureThemeSuggestions.add({key: theme, label: theme});
      }
    }
    for (const adventureThemeSuggestion of adventureThemeSuggestions) {
      if (!Array.from(this.adventureThemeSuggestions).find(t => t.key === adventureThemeSuggestion.key)) {
        this.adventureThemeSuggestions.add(adventureThemeSuggestion);
      }
    }

    const tagSuggestions = game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_TAGS);
    this.adventureTagSuggestions = tagSuggestions.map(e => e.trim()).filter(e => e).map(e => {
      return {key: e, label: e};
    });

    this.hasSquareGrids = game.scenes.some(s => s.grid.type === CONST.GRID_TYPES.SQUARE)
    this.hasHexGrids = game.scenes.some(s => [CONST.GRID_TYPES.HEXODDR, CONST.GRID_TYPES.HEXEVENR, CONST.GRID_TYPES.HEXODDQ, CONST.GRID_TYPES.HEXEVENQ].includes(s.grid.type))
  }

  initialize(type) {
    const folders = game.folders.filter((f) => f.type === type);
    const documents = game.collections.get(type) || [];
    return {
      folders,
      documents,
      tree: this.constructor.setupFolders(folders, documents),
    };
  }

  /**
   * Populate a single folder with child folders and content
   * This method is called recursively when building the folder tree
   * @param {Folder|null} folder          A parent folder being populated or null for the root node
   * @param {Folder[]} folders            Remaining unassigned folders which may be children of this one
   * @param {ClientDocument[]} documents  Remaining unassigned documents which may be children of this one
   * @param {object} [options={}]         Options which configure population
   * @param {boolean} [options.allowChildren=true]  Allow additional child folders
   * @private
   */
  static _classifyFolderContent(folder, folders, documents, {allowChildren=true}={}) {
    const sort = folder?.sorting === "a" ? this._sortAlphabetical : this._sortStandard;

    // Partition folders into children and unassigned folders
    const [unassignedFolders, subfolders] = folders.partition(f => allowChildren && (f.folder === folder));
    subfolders.sort(sort);

    // Partition documents into folder contents and unassigned documents
    const [unassignedDocuments, contents] = documents.partition(e => e.folder === folder);
    contents.sort(sort);

    // Return the classified content
    return {folders: subfolders, documents: contents, unassignedFolders, unassignedDocuments};
  }

  /**
   * Sort two Documents using their numeric sort fields.
   * @param {Document} a    Some Document
   * @param {Document} b    Some other Document
   * @returns {number}      The sort order between documents a and b
   * @private
   */
  static _sortStandard(a, b) {
    return a.sort - b.sort;
  }

  /**
   * Sort two Documents by name, alphabetically.
   * @param {Document} a    Some Document
   * @param {Document} b    Some other Document
   * @returns {number}      The sort order between documents a and b
   * @private
   */
  static _sortAlphabetical(a, b) {
    return a.name.localeCompare(b.name);
  }

  /**
   * Given a Document type and a list of Document instances, set up the Folder tree
   * @param {Folder[]} folders        The Array of Folder objects to organize
   * @param {ClientDocument[]} documents  The Array of Document objects to organize
   * @returns {object}                A tree structure containing the folders and documents
   */
  static setupFolders(folders, documents) {
    documents = documents.filter(d => d.visible);
    const handled = new Set();
    const createNode = (root, folder, depth) => {
      return {root, folder, depth, visible: false, children: [], documents: []};
    };

    // Create the tree structure
    const tree = createNode(true, null, 0);
    const depths = [[tree]];

    // Iterate by folder depth, populating content
    for ( let depth=1; depth<=CONST.FOLDER_MAX_DEPTH+1; depth++ ) {
      const allowChildren = depth <= CONST.FOLDER_MAX_DEPTH;
      depths[depth] = [];
      const nodes = depths[depth-1];
      if ( !nodes.length ) break;
      for ( const node of nodes ) {
        const folder = node.folder;
        if ( !node.root ) { // Ensure we don't encounter any infinite loop
          if ( handled.has(folder.id) ) continue;
          handled.add(folder.id);
        }

        // Classify content for this folder
        const classified = this._classifyFolderContent(folder, folders, documents, {allowChildren});
        node.documents = classified.documents;
        node.children = classified.folders.map(folder => createNode(false, folder, depth));
        depths[depth].push(...node.children);

        // Update unassigned content
        folders = classified.unassignedFolders;
        documents = classified.unassignedDocuments;
      }
    }

    // Populate left-over folders at the root level of the tree
    for ( const folder of folders ) {
      const node = createNode(false, folder, 1);
      const classified = this._classifyFolderContent(folder, folders, documents, {allowChildren: false});
      node.documents = classified.documents;
      documents = classified.unassignedDocuments;
      depths[1].push(node);
    }

    // Populate left-over documents at the root level of the tree
    if ( documents.length ) {
      tree.documents.push(...documents);
      tree.documents.sort(this._sortStandard);
    }

    // Recursively filter visibility of the tree
    const filterChildren = node => {
      node.children = node.children.filter(child => {
        filterChildren(child);
        return child.visible;
      });
      node.visible = node.root || game.user.isGM || ((node.children.length + node.documents.length) > 0);

      // Populate some attributes of the Folder document
      if ( node.folder ) {
        node.folder.displayed = node.visible;
        node.folder.depth = node.depth;
        node.folder.children = node.children;
      }
    };
    filterChildren(tree);
    return tree;
  }

  /** @inheritDoc */
  static DEFAULT_OPTIONS = {
    id: 'scene-packer-exporter',
    tag: 'form',
    classes: ['scene-packer'],
    window: { title: 'SCENE-PACKER.exporter.name', resizable: true },
    position: { width: 700, height: 720 },
    form: { handler: Exporter.#onSubmit },
    actions: {
      collapseAll: Exporter.prototype.collapseAll,
      toggleAll: Exporter.prototype.toggleAll,
      saveTemplate: Exporter.prototype._saveTemplate,
      loadTemplate: Exporter.prototype._loadTemplate,
      addPlayerLevel: Exporter.prototype._addPlayerLevel,
    },
  };

  /** @inheritDoc */
  static PARTS = {
    form: { template: 'modules/scene-packer/templates/export-import/exporter.hbs', scrollable: ['ol.directory-list', '.tab[data-tab="options"]'] },
  };

  /** @inheritDoc */
  tabGroups = { sections: 'options' };

  /** @inheritDoc */
  async _prepareContext() {
    const worldData = game.world;
    return {
      scenes: this.Scene,
      actors: this.Actor,
      items: this.Item,
      journals: this.JournalEntry,
      tables: this.RollTable,
      playlists: this.Playlist,
      cards: this.Cards,
      macros: this.Macro,
      summary: game.i18n.format('SCENE-PACKER.exporter.selected-count', {count: 0}),
      complete: this.complete,
      packageName: worldData.title,
      packageAuthor: game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_AUTHOR) || '',
      packageVersion: worldData.version || '1.0.0',
      packageCover: worldData.background,
      packageDescription: worldData.description,
      packageDiscord: game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_DISCORD) || '',
      packageEmail: game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_EMAIL) || '',
      packageUrl: game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_URL) || '',
      packageWelcomeJournal: game.settings.get(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_WELCOME_JOURNAL) || '',
      adventureSystem: game.system.id,
      adventureCategoryOptions: this.adventureCategoryOptions,
      adventureThemeSuggestions: Array.from(this.adventureThemeSuggestions),
      adventureTagSuggestions: this.adventureTagSuggestions,
      hasSquareGrids: this.hasSquareGrids,
      hasHexGrids: this.hasHexGrids,
    };
  }

  static async #onSubmit(event, form, fd) {
    const formData = fd.object;
    this._updateCounts();

    const invalid = [];
    for (const field of ['packageName', 'author']) {
      if (!formData[field]) {
        invalid.push(field);
      }
    }
    if (!formData.discordId && !formData.email) {
      invalid.push('email or discordId');
    }
    if (invalid.length) {
      DialogV2.prompt({
        window: {title: 'SCENE-PACKER.exporter.invalid.title'},
        content: game.i18n.format('SCENE-PACKER.exporter.invalid.fields', {
          fields: `<li>${invalid.join('</li><li>')}</li>`,
        }),
        rejectClose: false,
      });
      throw new Error(
        `You must specify values for the following fields: ${invalid.join(
          ', '
        )}`
      );
    }

    const packageDescription = formData.packageDescription || '';

    const themes = Array.from(new Set(formData.themes.split(',').map(e => e.toLowerCase().trim()).filter(e => e)));
    game.settings.set(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_THEMES, themes);

    const tags = Array.from(new Set(formData.tags.split(',').map(e => e.toLowerCase().trim()).filter(e => e)));
    game.settings.set(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_TAGS, tags);

    game.settings.set(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_AUTHOR, formData.author);
    game.settings.set(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_DISCORD, formData.discordId || '');
    game.settings.set(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_EMAIL, formData.email || '');
    game.settings.set(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_URL, formData.externalLink || '');
    game.settings.set(CONSTANTS.MODULE_NAME, CONSTANTS.SETTING_EXPORT_TO_MOULINETTE_WELCOME_JOURNAL, formData.welcomeJournal || '');

    const playerLevels = [];
    if (typeof formData.playerLevelRecommended === 'number') {
      const recommended = parseInt(formData.playerLevelRecommended, 10);
      const min = parseInt(formData.playerLevelMin, 10) || recommended;
      const max = parseInt(formData.playerLevelMax, 10) || recommended;

      if (min && max && recommended) {
        playerLevels.push({min, max, recommended});
      }
    }

    if (formData.playerLevelMin?.length
      && formData.playerLevelMin?.length === formData.playerLevelMax?.length
      && formData.playerLevelMax?.length === formData.playerLevelRecommended?.length) {
      for (let i = 0; i < formData.playerLevelMin.length; i++) {
        const recommended = parseInt(formData.playerLevelRecommended[i], 10);
        const min = parseInt(formData.playerLevelMin[i], 10) || recommended;
        const max = parseInt(formData.playerLevelMax[i], 10) || recommended;

        if (min && max && recommended) {
          playerLevels.push({min, max, recommended});
        }
      }
    }

    const recommendedPlayerCount = parseInt(formData.playersRecommended, 10) || 0;

    const exporter = new ExporterProgress({
      packageName: formData.packageName,
      packageDescription: packageDescription,
      packageCover: formData.packageCover,
      email: formData.email,
      discordId: formData.discordId,
      selections: this.selected,
      exporterData: new ExporterData({
        packageName: formData.packageName,
        author: formData.author,
        packageDescription: formData.packageDescription,
        packageCover: formData.packageCover,
        email: formData.email,
        discordId: formData.discordId,
        externalLink: formData.externalLink,
        welcomeJournal: formData.welcomeJournal,
        system: formData.system || '',
        category: formData.adventureCategory || '',
        playHours: parseInt(formData.duration, 10) || 0,
        players: {
          min: parseInt(formData.playersMin, 10) || recommendedPlayerCount,
          max: parseInt(formData.playersMax, 10) || recommendedPlayerCount,
          recommended: recommendedPlayerCount,
        },
        playerLevels: playerLevels,
        themes: themes,
        tokenStyles: formData.tokenStyles,
        pregen: formData.pregen === 'yes',
        grid: formData.grid,
        tags: tags,
        allowCompleteImport: formData.allowCompleteImport === 'yes',
        version: formData.version,
      }),
    });
    exporter.render({force: true});
    setTimeout((exporter) => {
      this.close();
      exporter.Process().then(({ dataZip } = response) => {
        dataZip.Download();
        this.complete = true;
        this.render();
      });
    }, 500, exporter);
  }

  /**
   * Collect all form data from the exporter form
   * @returns {Object} Object containing all form metadata and document selections
   * @private
   */
  _collectFormData() {
    const formData = new (foundry.applications.ux?.FormDataExtended ?? FormDataExtended)(this.element).object;

    let welcomeJournalName = '';
    if (formData.welcomeJournal) {
      const collection = CONFIG.JournalEntry?.collection?.instance;
      if (collection) {
        const journal = collection.get(formData.welcomeJournal);
        if (journal) {
          welcomeJournalName = journal.name;
        }
      }
    }

    const players = {};
    const recommendedPlayers = parseInt(formData.playersRecommended, 10);
    const minPlayers = parseInt(formData.playersMin, 10);
    const maxPlayers = parseInt(formData.playersMax, 10);
    if (recommendedPlayers) {
      players.recommended = recommendedPlayers;
    }
    if (minPlayers) {
      players.min = minPlayers;
    }
    if (maxPlayers) {
      players.max = maxPlayers;
    }

    // Collect player levels - handle both single values and arrays
    const playerLevels = [];
    if (typeof formData.playerLevelRecommended === 'number' || typeof formData.playerLevelMin === 'number' || typeof formData.playerLevelMax === 'number') {
      const recommended = parseInt(formData.playerLevelRecommended, 10);
      const min = parseInt(formData.playerLevelMin, 10);
      const max = parseInt(formData.playerLevelMax, 10);
      const playerLever = {};
      if (Number.isFinite(recommended)) {
        playerLever.recommended = recommended;
      }
      if (Number.isFinite(min)) {
        playerLever.min = min;
      }
      if (Number.isFinite(max)) {
        playerLever.max = max;
      }

      if (Object.keys(playerLever).length > 0) {
        playerLevels.push(playerLever);
      }
    }

    if (formData.playerLevelMin?.length || formData.playerLevelMax?.length || formData.playerLevelRecommended?.length) {
      const minArr = Array.isArray(formData.playerLevelMin) ? formData.playerLevelMin : [];
      const maxArr = Array.isArray(formData.playerLevelMax) ? formData.playerLevelMax : [];
      const recArr = Array.isArray(formData.playerLevelRecommended) ?
        formData.playerLevelRecommended :
        [];

      const longestLength = Math.max(minArr.length, maxArr.length, recArr.length);

      for (let i = 0; i < longestLength; i++) {
        const recommended = parseInt(recArr[i], 10);
        const min = parseInt(minArr[i], 10);
        const max = parseInt(maxArr[i], 10);

        const playerLevel = {};
        if (Number.isFinite(recommended)) {
          playerLevel.recommended = recommended;
        }
        if (Number.isFinite(min)) {
          playerLevel.min = min;
        }
        if (Number.isFinite(max)) {
          playerLevel.max = max;
        }

        if (Object.keys(playerLevel).length > 0) {
          playerLevels.push(playerLevel);
        }
      }
    }

    const tokenStyles = Array.from(this.element.querySelectorAll('input[name="tokenStyles"]:checked'), el => el.value);

    const grid = Array.from(this.element.querySelectorAll('input[name="grid"]:checked'), el => el.value);

    const pregen = formData.pregen === 'yes';

    const themes = Array.from(new Set(
      (formData.themes || '').split(',')
        .map(e => e.toLowerCase().trim())
        .filter(e => e)
    ));

    const tags = Array.from(new Set(
      (formData.tags || '').split(',')
        .map(e => e.toLowerCase().trim())
        .filter(e => e)
    ));

    const documentTypes = [...CONSTANTS.PACK_IMPORT_ORDER, 'Folder'];
    const selections = {};

    documentTypes.forEach(type => {
      selections[type] = [];
      this.element.querySelectorAll(`input[data-type="${type}"]:checked`).forEach(el => {
        const id = el.value;
        const collection = CONFIG[type]?.collection?.instance;
        if (collection) {
          const doc = collection.get(id);
          if (doc) {
            selections[type].push({
              id: doc.id,
              name: doc.name,
            });
          }
        }
      });
    });

    // Capture individually-selected playlist sounds. PlaylistSound is an
    // embedded document (no top-level collection), so resolve its name by
    // looking it up inside the playlists. This lets a saved template carry the
    // exact sounds a package uses, so the playlist is trimmed on export.
    selections.PlaylistSound = [];
    this.element.querySelectorAll('input[data-type="PlaylistSound"]:checked').forEach(el => {
      const id = el.value;
      let name = id;
      for (const playlist of game.playlists) {
        const sound = playlist.sounds.get(id);
        if (sound) {
          name = sound.name;
          break;
        }
      }
      selections.PlaylistSound.push({ id, name });
    });

    return {
      name: formData.packageName,
      author: formData.author,
      version: formData.version,
      description: formData.packageDescription || '',
      cover_image: formData.packageCover,
      external_link: formData.externalLink,
      email: formData.email,
      discordId: formData.discordId,
      system: formData.system || '',
      category: formData.adventureCategory || '',
      play_hours: parseInt(formData.duration, 10) || 0,
      welcome_journal: formData.welcomeJournal,
      welcome_journal_name: welcomeJournalName,
      allow_complete_import: formData.allowCompleteImport === 'yes',
      players: players,
      player_levels: playerLevels,
      token_styles: tokenStyles,
      grid: grid,
      pregen: pregen,
      themes: themes,
      tags: tags,
      selections: selections,
    };
  }

  /**
   * Handler for Save Template button
   * @param {Event} event
   */
  async _saveTemplate(event) {
    event.preventDefault();

    try {
      const template = new ExporterTemplate(this._collectFormData());
      template.download();

      ui.notifications.info(game.i18n.localize('SCENE-PACKER.exporter.template.save-success'));
    } catch (err) {
      console.error('Error saving template:', err);
      ui.notifications.error(
        game.i18n.format('SCENE-PACKER.exporter.template.save-error', { error: err.message })
      );
    }
  }

  /**
   * Handler for Load Template button
   * @param {Event} event
   */
  async _loadTemplate(event) {
    event.preventDefault();

    // Create file input element
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';

    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      try {
        const text = await file.text();
        const template = ExporterTemplate.fromJSON(text);
        const missing = template.getMissingItems();

        if (missing.length > 0) {
          const proceed = await this._showMissingItemsDialog(missing);
          if (!proceed) {
            return;
          }
        }

        await this._applyTemplate(template);

        ui.notifications.info(game.i18n.localize('SCENE-PACKER.exporter.template.load-success'));
      } catch (err) {
        console.error('Error loading template:', err);
        ui.notifications.error(
          game.i18n.format('SCENE-PACKER.exporter.template.load-error', { error: err.message })
        );
      }
    };

    input.click();
  }

  /**
   * Show dialog warning about missing items
   * @param {Array} missingItems - Array of missing items
   * @returns {Promise<boolean>} True if user wants to proceed
   */
  async _showMissingItemsDialog(missingItems) {
    const content = await renderTemplate(
      'modules/scene-packer/templates/export-import/template-missing-documents.hbs',
      { missingItems }
    );

    return DialogV2.confirm({
      window: {title: 'SCENE-PACKER.exporter.template.missing-title'},
      content: content,
      rejectClose: false,
    });
  }

  /**
   * Apply a template to the form
   * @param {ExporterTemplate} template
   */
  async _applyTemplate(template) {
    const html = this.element;
    const setValue = (selector, value) => {
      const el = html.querySelector(selector);
      if (el) {
        el.value = value;
      }
    };
    const setChecked = (selector, checked) => html.querySelectorAll(selector).forEach(el => el.checked = checked);

    setValue('#SP-export-packageName', template.name || '');
    setValue('#SP-export-author', template.author || '');
    setValue('#SP-export-version', template.version || '');
    setValue('#SP-export-packageCover', template.cover_image || '');
    setValue('#SP-export-email', template.email || '');
    setValue('#SP-export-discordId', template.discordId || '');
    setValue('#SP-export-externalLink', template.external_link || '');
    setValue('#SP-export-welcomeJournal', template.welcome_journal || '');
    setValue('#SP-export-system', template.system || '');
    setValue('#SP-export-adventureCategory', template.category || '');
    setValue('#SP-export-duration', template.play_hours || '');

    // An active editor ignores value changes, so replace it. Parsed from HTML because v12's
    // HTMLProseMirrorElement.create sets the value after the constructor has read it.
    const editor = html.querySelector('prose-mirror[name="packageDescription"]');
    editor?.insertAdjacentHTML('afterend', `<prose-mirror id="SP-export-packageDescription" name="packageDescription" value="${Handlebars.escapeExpression(template.description || '')}"></prose-mirror>`);
    editor?.remove();

    if (template.players) {
      setValue('#SP-export-playersRecommended', template.players.recommended || '');
      setValue('#SP-export-playersMin', template.players.min || '');
      setValue('#SP-export-playersMax', template.players.max || '');
    }

    const addButton = html.querySelector('#SP-export-player-levels-add');
    const rows = addButton.parentElement.querySelectorAll(':scope > .form-group');
    rows.forEach((row, i) => i && row.remove());

    if (template.player_levels && template.player_levels.length > 0) {
      const firstRow = rows[0];
      const firstLevel = template.player_levels[0];
      firstRow.querySelector('input[name="playerLevelRecommended"]').value = firstLevel.recommended || '';
      firstRow.querySelector('input[name="playerLevelMin"]').value = firstLevel.min || '';
      firstRow.querySelector('input[name="playerLevelMax"]').value = firstLevel.max || '';

      for (let i = 1; i < template.player_levels.length; i++) {
        this._addPlayerLevel(null, addButton, template.player_levels[i]);
      }
    }

    setChecked('input[name="grid"]', false);
    if (template.grid && Array.isArray(template.grid)) {
      template.grid.forEach(gridType => {
        setChecked(`input[name="grid"][value="${gridType}"]`, true);
      });
    }

    setChecked('input[name="tokenStyles"]', false);
    if (template.token_styles && Array.isArray(template.token_styles)) {
      template.token_styles.forEach(style => {
        setChecked(`input[name="tokenStyles"][value="${style}"]`, true);
      });
    }

    setChecked('#SP-export-pregen-yes', !!template.pregen);
    setChecked('#SP-export-pregen-no', !template.pregen);

    setChecked('#SP-export-allow-import-yes', !!template.allow_complete_import);
    setChecked('#SP-export-allow-import-no', !template.allow_complete_import);

    if (template.themes && Array.isArray(template.themes)) {
      setValue('#SP-export-theme', template.themes.join(', '));
    }

    if (template.tags && Array.isArray(template.tags)) {
      setValue('#SP-export-tags', template.tags.join(', '));
    }

    setChecked('div.tab:not([data-tab=options]) input[type="checkbox"]', false);

    if (template.selections) {
      const documentTypes = ['Scene', 'Actor', 'Item', 'JournalEntry', 'RollTable', 'Cards', 'Playlist', 'Macro', 'Folder'];

      documentTypes.forEach(type => {
        if (template.selections[type] && Array.isArray(template.selections[type])) {
          template.selections[type].forEach(item => {
            const collection = CONFIG[type]?.collection?.instance;
            if (collection && collection.get(item.id)) {
              setChecked(`input[data-type="${type}"][value="${item.id}"]`, true);
            }
          });
        }
      });

      // Restore individually-selected playlist sounds. PlaylistSound is an
      // embedded document with no top-level CONFIG collection, so it is handled
      // separately from the documentTypes loop above: just tick the matching
      // sound checkbox if it exists in the rendered playlist tree.
      if (Array.isArray(template.selections.PlaylistSound)) {
        template.selections.PlaylistSound.forEach(item => {
          setChecked(`input[data-type="PlaylistSound"][value="${item.id}"]`, true);
        });
      }
    }

    this._updateCounts();
  }

  /**
   * Add a row of player level inputs before the add button.
   * @param {Event|null} event
   * @param {HTMLElement} target - The add button.
   * @param {Object} [level] - Initial values.
   */
  _addPlayerLevel(event, target, level = {}) {
    const placeholder = key => game.i18n.localize(`SCENE-PACKER.exporter.options.adventure-player-level-${key}-placeholder`);
    target.insertAdjacentHTML('beforebegin', `<div class="form-group">
              <input type="number" name="playerLevelRecommended" min="0" value="${level.recommended || ''}" placeholder="${placeholder('recommended')}" autocomplete="off">
              <input type="number" name="playerLevelMin" min="0" value="${level.min || ''}" placeholder="${placeholder('min')}" autocomplete="off">
              <input type="number" name="playerLevelMax" min="0" value="${level.max || ''}" placeholder="${placeholder('max')}" autocomplete="off">
              <span class="spacer"></span>
            </div>`);
  }

  /** @inheritDoc */
  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;
    this.changeTab(this.tabGroups.sections, 'sections', {force: true, updatePosition: false});

    for (const directory of html.querySelectorAll('.directory-list')) {
      directory.addEventListener('click', event => {
        const header = event.target.closest('.folder-header');
        const checkbox = event.target.closest("input[type='checkbox']");
        const entity = event.target.closest('.directory-item.entity');
        if (checkbox) {
          this._onClickCheckbox(event, checkbox);
        } else if (header) {
          this._toggleFolder(header);
        } else if (entity) {
          this._onClickEntityName(event, entity);
        }
      });

      const observer = new IntersectionObserver(this._onLazyLoadImage.bind(this), {root: directory});
      directory.querySelectorAll('.directory-item').forEach(li => observer.observe(li));

      new SearchFilterImpl({
        inputSelector: 'input[name="search"]',
        contentSelector: '.directory-list',
        callback: this._onSearchFilter.bind(this),
      }).bind(directory.closest('.tab'));
    }

    const addSuggestion = (input, select) => select?.addEventListener('change', (event) => {
      const values = new Set(input.value.split(',').map(e => e.trim()).filter(e => e));
      const value = event.target.value;
      if (value && !values.has(value)) {
        values.add(value);
        input.value = Array.from(values).join(', ');
      }
    });
    addSuggestion(html.querySelector('#SP-export-theme'), html.querySelector('#SP-export-theme-suggestions'));
    addSuggestion(html.querySelector('#SP-export-tags'), html.querySelector('#SP-export-tags-suggestions'));

    const welcomeJournal = html.querySelector('#SP-export-welcomeJournal');
    welcomeJournal?.addEventListener('dragover', event => event.preventDefault());
    welcomeJournal?.addEventListener('drop', this._onDrop.bind(this));
  }

  async _onDrop(event) {
    event.preventDefault();
    let data;
    try {
      data = JSON.parse(event?.dataTransfer?.getData('text/plain'));
    } catch (err) {
      return;
    }

    if (data?.type !== 'JournalEntry') {
      return;
    }

    if (!data?.id && data?.uuid) {
      data.id = data.uuid.split('.').pop();
    }

    if (!data?.id) {
      return;
    }

    event.target.value = data.id;
  }

  /**
   * Handle clicking on a Checkbox
   * @param {Event} event   The originating click event
   * @protected
   */
  _onClickCheckbox(event, element) {
    event.stopPropagation();
    const isBeingTicked = element.checked;
    element.closest('li').querySelectorAll('input[type="checkbox"]').forEach(input => input.checked = isBeingTicked);
    if (isBeingTicked) {
      this._checkParentFolders(element);
    }

    const playlistSounds = element.closest('ul.playlist-sounds');
    if (playlistSounds) {
      // Allow playlist sounds to be individually selected within a playlist
      const checkboxes = Array.from(playlistSounds.querySelectorAll('input[type="checkbox"]'));
      const numChecked = checkboxes.filter(c => c.checked).length;
      const allChecked = checkboxes.length === numChecked;
      const playlist = playlistSounds.parentElement.querySelector(':scope > label input[type="checkbox"]');
      if (playlist) {
        playlist.checked = allChecked;
        playlist.indeterminate = numChecked > 0 && !allChecked;
      }
    }
    this._updateCounts();
  }

  /**
   * Tick the checkbox of every folder containing the element.
   * @param {HTMLElement} element
   */
  _checkParentFolders(element) {
    let folder = element.closest('.directory-item.folder');
    while (folder) {
      folder.querySelectorAll(':scope > header input[type="checkbox"]').forEach(input => input.checked = true);
      folder = folder.parentElement.closest('.directory-item.folder');
    }
  }

  /**
   * Handle clicking on an Entity name
   * @param {Event} event   The originating click event
   * @param {HTMLElement} element   The clicked entity
   * @protected
   */
  _onClickEntityName(event, element) {
    if (event.target instanceof HTMLAnchorElement) {
      // Clicked a direct link
      return;
    }

    if (event.target.closest('ul.playlist-sounds')) {
      // Bubble the event up to the individual checkbox
      return;
    }

    event.preventDefault();
    const input = element.querySelector('input[type="checkbox"]');
    input.checked = !input.checked;
    if (input.checked) {
      this._checkParentFolders(input);
    }
    this._updateCounts();
  }

  /**
   * Updates the count of entities selected
   */
  _updateCounts() {
    this.selected = Array.from(this.element.querySelectorAll('div.tab:not([data-tab=options]) input[type="checkbox"]:checked'));
    const summary = this.element.querySelector('footer p.summary');
    if (summary) {
      summary.textContent = game.i18n.format('SCENE-PACKER.exporter.selected-count', {
        count: this.selected.length,
      });
    }
  }

  /**
   * Collapse all subfolders
   */
  collapseAll() {
    this.element.querySelectorAll('li.folder').forEach(el => {
      el.classList.add('collapsed');
      el.classList.remove('expanded');
    });
  }

  /**
   * Toggle all checkboxes on this tab
   * @param {MouseEvent} event    The originating click event
   * @param {HTMLElement} target  The toggle control
   */
  toggleAll(event, target) {
    const container = target.closest('div.tab');
    const state = target.dataset.state !== '1';
    target.dataset.state = state ? '1' : '0';
    container.querySelectorAll('input[type="checkbox"]').forEach(input => input.checked = state);
    this._updateCounts();
  }

  /**
   * Handle toggling the collapsed or expanded state of a folder
   * @param {HTMLElement} header    The clicked folder header
   */
  _toggleFolder(header) {
    const folder = header.parentElement;
    if (folder.classList.contains('collapsed')) {
      folder.classList.remove('collapsed');
      folder.classList.add('expanded');
    } else {
      for (const el of [folder, ...folder.querySelectorAll('.folder')]) {
        el.classList.add('collapsed');
        el.classList.remove('expanded');
      }
    }
  }

  _onSearchFilter(event, query, rgx, html) {
    const isSearch = !!query;
    let entityIds = new Set();
    let folderIds = new Set();

    // Match documents and folders
    if (isSearch && this[html.dataset.entity]) {
      // Match document names
      for (let d of this[html.dataset.entity].documents) {
        if (rgx.test(SearchFilterImpl.cleanQuery(d.name))) {
          entityIds.add(d.id);
          const folderId = d.folder?.id;
          if (folderId) {
            folderIds.add(folderId);
          }
        }
      }

      // Match folder tree
      const includeFolders = (fids) => {
        const folders = this[html.dataset.entity].folders.filter((f) =>
          fids.has(f.id)
        );
        const pids = new Set();
        const parentIDs = folders.filter((f) => f.ancestors?.length).map((f) => f.ancestors.map((a) => a.id)).flat();
        if (parentIDs.length) {
          pids.add(...parentIDs);
        }
        if (pids.size) {
          pids.forEach((p) => folderIds.add(p));
          includeFolders(pids);
        }
      };
      includeFolders(folderIds);
    }

    // Toggle each directory item
    for (let el of html.querySelectorAll('.directory-item')) {
      // Entities
      if (el.classList.contains('entity')) {
        el.style.display =
          !isSearch || entityIds.has(el.dataset.entityId) ? 'flex' : 'none';
      }

      // Folders
      if (el.classList.contains('folder')) {
        let match = isSearch && folderIds.has(el.dataset.folderId);
        el.style.display = !isSearch || match ? 'flex' : 'none';
        if (isSearch && match) {
          el.classList.remove('collapsed');
          el.classList.add('expanded');
        } else {
          el.classList.toggle(
            'collapsed',
            !game.folders._expanded[el.dataset.folderId]
          );
          el.classList.toggle(
            'expanded',
            game.folders._expanded[el.dataset.folderId]
          );
        }
      }
    }
  }

  /**
   * Handle lazy loading for images to only load them once they become observed
   * @param {HTMLElement[]} entries               The entries which are now observed
   * @param {IntersectionObserver} observer       The intersection observer instance
   */
  _onLazyLoadImage(entries, observer) {
    for (let e of entries) {
      if (!e.isIntersecting) {
        continue;
      }
      const li = e.target;

      // Background Image
      if (li.dataset.backgroundImage) {
        li.style['background-image'] = `url("${li.dataset.backgroundImage}")`;
        delete li.dataset.backgroundImage;
      }

      // Avatar image
      const img = li.querySelector('img');
      if (img && img.dataset.src) {
        img.src = img.dataset.src;
        delete img.dataset.src;
      }

      // No longer observe the target
      observer.unobserve(e.target);
    }
  }
}

/**
 * Exporter Data represents the data set that gets sent to and from Moulinette.
 */
export class ExporterData {
  constructor({
    packageName = '',
    author = '',
    packageDescription = '',
    packageCover = '',
    email = '',
    discordId = '',
    externalLink = '',
    welcomeJournal = '',
    system = '',
    category = '',
    playHours = 0,
    players = {min: 0, max: 0, recommended: 0},
    playerLevels = [],
    tokenStyles = [],
    pregen = false,
    grid = [],
    themes = [],
    tags = [],
    allowCompleteImport = true,
    version = '1.0.0',
  } = {}) {
    this.name = packageName;
    this.author = author;
    this.version = version;
    this.description = packageDescription;
    this.external_link = externalLink;
    this.cover_image = packageCover;
    this.email = email;
    this.discordId = discordId;
    this.allow_complete_import = allowCompleteImport;
    this.system = system;
    this.category = category;
    this.play_hours = playHours;
    this.players = players;
    this.player_levels = playerLevels;
    this.token_styles = tokenStyles;
    this.pregen = pregen;
    this.grid = grid;
    this.themes = themes;
    this.tags = tags;
    this.welcome_journal = welcomeJournal;
    /**
     * @type {Object<string, number>}
     */
    this.counts = {};
  }

  /**
   * Triggers a download of the exporter data as JSON.
   */
  DownloadJSON() {
    const content = JSON.stringify(this, null, 2);
    const filename = this.name.slugify({ strict: true }) || 'export';

    if (typeof foundry?.utils?.saveDataToFile === 'function') {
      foundry.utils.saveDataToFile(content, 'text/json', `${filename}.json`);
    } else {
      const blob = new Blob([content], {type: 'text/json'});

      // Create an element to trigger the download
      const a = document.createElement('a');
      a.href = window.URL.createObjectURL(blob);
      a.download = `${filename}.json`;

      // Dispatch a click event to the element
      a.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, view: window}));
      setTimeout(() => window.URL.revokeObjectURL(a.href), 100);
    }
  }

  /**
   * Parse JSON into ExporterData
   * @param {object|string} json - The JSON to assign
   * @return {ExporterData}
   */
  static FromJSON(json) {
    if (typeof json === 'string') {
      json = JSON.parse(json);
    }
    return Object.assign(new ExporterData(), json);
  }
}
