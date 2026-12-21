import AssetReport from '../asset-report.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const SearchFilterImpl = foundry.applications.ux?.SearchFilter ?? SearchFilter;

/**
 * Module Selection for the Asset Report
 */
export default class ModuleSelect extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(resolve, reject, {mode = AssetReport.Modes.World, scene = null} = {}) {
    super();
    this.resolve = resolve;
    this.reject = reject;
    this.mode = mode;
    this.sceneName = scene?.name || '';
    this._expanded = false;
    this._checked = {};
    this._webExternal = true;
    this._submitted = false;

    if (game.modules.get('scene-packer') && ScenePacker?.instances) {
      Object.keys(ScenePacker.instances).forEach(name => {
        this._checked[name] = true;
        // Automatically include dependencies too
        const module = game.modules.get(name);
        if (module) {
          (module.dependencies || []).forEach(dep => {
            if (dep?.name) {
              this._checked[dep.name] = true;
            }
          });
        }
      });
      this._checked['scene-packer'] = true;
    }

    this._searchFilter = new SearchFilterImpl({
      inputSelector: 'input[name="search"]',
      contentSelector: '.package-list',
      callback: this._onSearchFilter.bind(this),
    });
  }

  /** @inheritDoc */
  static DEFAULT_OPTIONS = {
    id: 'asset-report-module-select',
    tag: 'form',
    classes: ['asset-report'],
    window: { title: 'SCENE-PACKER.asset-report.module-select.title' },
    position: { width: 680 },
    form: { handler: ModuleSelect.#onSubmit, closeOnSubmit: true },
    actions: {
      cancel: function () { return this.close(); },
      expand: ModuleSelect.prototype._onExpandCollapse,
    },
  };

  /** @inheritDoc */
  static PARTS = {
    form: { template: 'modules/scene-packer/templates/asset-report/module-select.html', scrollable: ['.package-list'] },
  };

  /** @inheritDoc */
  get title() {
    return `${game.i18n.localize('SCENE-PACKER.asset-report.name')} - ${super.title}`;
  }

  /** @inheritDoc */
  async _prepareContext() {
    const modules = game.modules.map(m => {
      const mod = m.toObject();
      mod.id = m.id;
      mod.activeModule = m.active;
      mod.dependencies = mod.dependencies ? mod.dependencies.map(d => d.id) : null;
      return mod;
    }).sort((a, b) => {
      if (this._checked[a.id] !== this._checked[b.id]) {
        return (this._checked[b.id] || 0) - (this._checked[a.id] || 0);
      }
      if (a.activeModule !== b.activeModule) {
        return b.activeModule - a.activeModule;
      }
      return a.title.localeCompare(b.title);
    });

    return {
      modules,
      expanded: this._expanded,
      webExternal: this._webExternal,
      sceneName: this.sceneName,
      mode: this.mode,
    };
  }

  /** @inheritDoc */
  _onRender(context, options) {
    super._onRender(context, options);
    this.element.querySelector('#scene-packer-module-select-web-external')
      ?.addEventListener('change', event => this._webExternal = event.currentTarget.checked);
    for (const [k, v] of Object.entries(this._checked)) {
      if (this.element.elements[k]) {
        this.element.elements[k].checked = v;
      }
    }
    this._searchFilter.bind(this.element);
  }

  /** @inheritDoc */
  _onClose(options) {
    super._onClose(options);
    if (!this._submitted && typeof this.reject === 'function') {
      this.reject();
    }
  }

  static async #onSubmit(event, form, formData) {
    const selections = [];
    for (let [k, v] of Object.entries(formData.object)) {
      if (!k || !v || k === '__scene-packer-web-external' || k === 'search') {
        continue;
      }
      selections.push(k);
    }

    this._submitted = true;
    if (typeof this.resolve === 'function') {
      this.resolve({selections, webExternal: this._webExternal});
    }
  }

  /**
   * Handle expanding or collapsing the display of descriptive elements
   * @private
   */
  _onExpandCollapse(event) {
    event.preventDefault();
    for (const input of this.element.querySelectorAll('.package-list input[type="checkbox"]')) {
      this._checked[input.name] = input.checked;
    }
    this._expanded = !this._expanded;
    this.render();
  }

  /**
   * Handle filtering modules
   * @private
   */
  _onSearchFilter(event, query, rgx, html) {
    for (let li of html.children) {
      if (!query) {
        li.classList.remove('hidden');
        continue;
      }
      const name = li.dataset.moduleName;
      const title = (li.querySelector('.package-title')?.textContent || '').trim();
      const author = (li.querySelector('.author')?.textContent || '').trim();
      const match = rgx.test(SearchFilterImpl.cleanQuery(name)) ||
        rgx.test(SearchFilterImpl.cleanQuery(title)) ||
        rgx.test(SearchFilterImpl.cleanQuery(author));
      li.classList.toggle('hidden', !match);
    }
  }
}
