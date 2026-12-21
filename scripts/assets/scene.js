import { AssetData } from './data.js';
import AssetReport from '../asset-report.js';

/**
 * The background and foreground image of each level.
 * @param {Scene} scene
 * @return {{background: string|null, foreground: string|null}[]}
 */
export function SceneImages(scene) {
  if (scene.levels) {
    return scene.levels.map(level => ({background: level.background?.src, foreground: level.foreground?.src}));
  }
  return [{background: scene.background?.src, foreground: scene.foreground}];
}

/**
 * Extract assets from the given scene
 * @param {Scene||ClientDocumentMixin} scene - The scene to extract assets from.
 * @return {AssetData}
 */
export async function ExtractSceneAssets(scene) {
  const data = new AssetData({
    id: scene?.id || '',
    name: scene?.name || '',
    documentType: scene?.documentName || 'Unknown',
  });

  if (!scene) {
    return data;
  }


  for (const {background, foreground} of SceneImages(scene)) {
    if (background) {
      await data.AddAsset({
        id: scene.id,
        key: 'img',
        parentID: scene.id,
        parentType: scene.documentName,
        documentType: scene.documentName,
        location: AssetReport.Locations.SceneBackground,
        asset: background,
      });
    }

    if (foreground) {
      await data.AddAsset({
        id: scene.id,
        key: 'foreground',
        parentID: scene.id,
        parentType: scene.documentName,
        documentType: scene.documentName,
        location: AssetReport.Locations.SceneForeground,
        asset: foreground,
      });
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

  for (const note of notes) {
    if (note.texture?.src) {
      await data.AddAsset({
        id: note.id,
        key: 'texture.src',
        parentID: scene.id,
        parentType: scene.documentName,
        documentType: note.documentName || 'Note',
        location: AssetReport.Locations.SceneNoteIcon,
        asset: note.texture.src,
      });
    }
  }

  for (const tile of tiles) {
    if (tile.texture?.src) {
      await data.AddAsset({
        id: tile.id,
        key: 'texture.src',
        parentID: scene.id,
        parentType: scene.documentName,
        documentType: tile.documentName || 'Tile',
        location: AssetReport.Locations.SceneTileImage,
        asset: tile.texture.src,
      });
    }

    const activeTileActions = foundry.utils.getProperty(tile, 'flags.monks-active-tiles.actions') || [];
    for (const action of activeTileActions) {
      const audioFile = action.data?.audiofile;
      if (audioFile) {
        await data.AddAsset({
          id: tile.id,
          key: 'monks-active-tile.audiofile',
          parentID: scene.id,
          parentType: scene.documentName,
          documentType: tile.documentName || 'Tile',
          location: AssetReport.Locations.SceneTileActiveSound,
          asset: audioFile,
        });
      }
    }

    const activeTileImages = foundry.utils.getProperty(tile, 'flags.monks-active-tiles.files') || [];
    for (const image of activeTileImages) {
      const imagePath = image.name;
      if (imagePath) {
        await data.AddAsset({
          id: tile.id,
          key: 'monks-active-tile.image',
          parentID: scene.id,
          parentType: scene.documentName,
          documentType: tile.documentName || 'Tile',
          location: AssetReport.Locations.SceneTileActiveImage,
          asset: imagePath,
        });
      }
    }
  }

  for (const drawing of drawings) {
    const texture = drawing?.texture || drawing?.texture;
    if (texture) {
      await data.AddAsset({
        id: drawing.id,
        key: 'img',
        parentID: scene.id,
        parentType: scene.documentName,
        documentType: drawing.documentName || 'Drawing',
        location: AssetReport.Locations.SceneDrawingImage,
        asset: texture,
      });
    }
  }

  for (const token of tokens) {
    if (token.texture?.src) {
      await data.AddAsset({
        id: token.id,
        key: 'texture.src',
        parentID: scene.id,
        parentType: scene.documentName,
        documentType: token.documentName || 'Token',
        location: AssetReport.Locations.SceneTokenImage,
        asset: token.texture.src,
      });
    }
  }

  for (const sound of sounds) {
    let path = sound?.path || sound?.path;
    if (path) {
      await data.AddAsset({
        id: sound.id,
        key: 'path',
        parentID: scene.id,
        parentType: scene.documentName,
        documentType: sound.documentName || 'AmbientSound',
        location: AssetReport.Locations.SceneAmbientSound,
        asset: path,
      });
    }
  }

  return data;
}
