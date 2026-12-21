import { CONSTANTS } from './constants.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export default class ResetImportPrompts extends HandlebarsApplicationMixin(ApplicationV2) {

  /** @inheritDoc */
  static DEFAULT_OPTIONS = {
    id: 'scene-packer-reset-import-prompts',
    tag: 'form',
    classes: ['scene-packer'],
    window: { title: 'SCENE-PACKER.reset-prompts.name' },
    position: { width: 400 },
    form: { handler: ResetImportPrompts.#onSubmit },
  };

  /** @inheritDoc */
  static PARTS = {
    form: { template: 'modules/scene-packer/templates/reset-import-prompts.hbs' },
  };

  /** @inheritDoc */
  async _prepareContext() {
    const instances = Object.values(ScenePacker.instances).map(m => {
      const module = game.modules.get(m.moduleName);
      return {
        id: module?.id || m.moduleName,
        name: module?.title || m.adventureName,
      };
    });
    return {
      instances,
    };
  }

  static async #onSubmit(event, form, formData) {
    const moduleName = formData.object['module-name'];
    if (!moduleName) {
      return;
    }

    await Promise.allSettled([
      game.settings.set(moduleName, CONSTANTS.SETTING_IMPORTED_VERSION, '0.0.0'),
      game.settings.set(moduleName, CONSTANTS.SETTING_PROMPTED, '0.0.0'),
      game.settings.set(moduleName, CONSTANTS.SETTING_SHOW_WELCOME_PROMPTS, true),
      game.settings.set(moduleName, CONSTANTS.SETTING_SYSTEM_MIGRATION_VERSION, '0.0.0'),
    ]);

    if (canvas?.scene?.getFlag(moduleName, CONSTANTS.SETTING_IMPORTED_VERSION)) {
      await canvas.scene.setFlag(moduleName, CONSTANTS.SETTING_IMPORTED_VERSION, '0.0.0');
    }

    setTimeout(() => {
      window.location.reload();
    }, 200);
  }
}
