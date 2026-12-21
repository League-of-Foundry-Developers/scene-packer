import {RelatedData} from './related-data.js';

/**
 * ExtractRelatedActiveTileData - extracts the entity UUIDs that are related to the given active tiles.
 * @param {Object[]|EmbeddedCollection} tiles - The tiles which might contain Monk's Active Tiles actions
 * @param {string} parentUUID - The UUID of the parent entity
 * @return {RelatedData}
 */
export function ExtractRelatedActiveTileData(tiles, parentUUID) {
  const relatedData = new RelatedData();
  const activeTiles = ScenePacker.GetActiveTilesData(tiles);

  if (!activeTiles.length) {
    return relatedData;
  }

  const extractActiveTileReference = (value) => {
    if (!value) {
      return undefined;
    }
    const entityParts = value.split('.');
    if (entityParts.length < 2 || !entityParts[0] || !entityParts[1]) {
      // Missing definition of the entity type and entity id, unable to match.
      return undefined;
    }
    return `${entityParts[0]}.${entityParts[1]}`;
  }
  let path = 'flags.monks-active-tiles.actions';
  for (const tile of activeTiles) {
    const actions = foundry.utils.getProperty(tile, path);
    for (const action of actions) {
      const entityReference = extractActiveTileReference(action?.entity?.id);
      if (entityReference && entityReference !== parentUUID) {
        // We have a reference to an entity that isn't this current scene.
        relatedData.AddRelation(parentUUID, {uuid: entityReference, path});
      }

      const itemReference = extractActiveTileReference(action?.item?.id);
      if (itemReference) {
        relatedData.AddRelation(parentUUID, {uuid: itemReference, path});
      }

      if (action?.sceneid?.id) {
        relatedData.AddRelation(parentUUID, {uuid: `Scene.${action.sceneid.id}`, path});
      } else if (action?.sceneid) {
        relatedData.AddRelation(parentUUID, {uuid: `Scene.${action.sceneid}`, path});
      }

      if (action?.location?.sceneId) {
        relatedData.AddRelation(parentUUID, {uuid: `Scene.${action.location.sceneId}`, path});
      }

      if (action?.macroid) {
        relatedData.AddRelation(parentUUID, {uuid: `Macro.${action.macroid}`, path});
      }

      if (action?.rolltableid?.id) {
        relatedData.AddRelation(parentUUID, {uuid: `RollTable.${action.rolltableid.id}`, path});
      } else if (action?.rolltableid) {
        relatedData.AddRelation(parentUUID, {uuid: `RollTable.${action.rolltableid}`, path});
      }
    }
  }

  return relatedData;
}
