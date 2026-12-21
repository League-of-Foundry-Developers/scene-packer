import { AssetData } from './data.js';
import AssetReport from '../asset-report.js';

/**
 * Extract assets from the given actor
 * @param {Actor|ClientDocumentMixin} actor - The actor to extract assets from.
 * @return {AssetData}
 */
export async function ExtractActorAssets(actor) {
  const data = new AssetData({
    id: actor?.id || '',
    name: actor?.name || '',
    documentType: actor?.documentName || 'Unknown',
  });

  if (!actor) {
    return data;
  }

  if (actor.img) {
    await data.AddAsset({
      id: actor.id,
      key: 'img',
      parentID: actor.id,
      parentType: actor.documentName,
      documentType: actor.documentName,
      location: AssetReport.Locations.ActorImage,
      asset: actor.img,
    });
  }

  const prototypeTokenImage = actor.prototypeToken?.texture?.src;
  if (prototypeTokenImage) {
    await data.AddAsset({
      id: actor.id,
      key: 'prototypeToken.texture.src',
      parentID: actor.id,
      parentType: actor.documentName,
      documentType: actor.documentName,
      location: AssetReport.Locations.ActorTokenImage,
      asset: prototypeTokenImage,
    });
  } else {
    const tokenImage = actor.token?.img ?? actor?.token?.img;
    if (tokenImage) {
      await data.AddAsset({
        id: actor.id,
        key: 'token.img',
        parentID: actor.id,
        parentType: actor.documentName,
        documentType: actor.documentName,
        location: AssetReport.Locations.ActorTokenImage,
        asset: tokenImage,
      });
    }
  }

  const items = [];
  const effects = [];

  if (actor.items?.size) {
    items.push(...Array.from(actor.items.values()));
  }
  if (actor.effects?.size) {
    effects.push(...Array.from(actor.effects.values()));
  }

  for (const item of items) {
    const img = item?.img || item?.img;
    if (img) {
      await data.AddAsset({
        id: item.id,
        key: 'img',
        parentID: actor.id,
        parentType: actor.documentName,
        documentType: item.documentName || 'Item',
        location: AssetReport.Locations.ActorItemImage,
        asset: img,
      });
    }
  }

  for (const effect of effects) {
    const img = effect?.img;
    if (img) {
      await data.AddAsset({
        id: effect.id,
        key: 'img',
        parentID: actor.id,
        parentType: actor.documentName,
        documentType: effect.documentName || 'ActiveEffect',
        location: AssetReport.Locations.ActorEffectImage,
        asset: img,
      });
    }
    const icon = effect?.img;
    if (icon) {
      await data.AddAsset({
        id: effect.id,
        key: 'icon',
        parentID: actor.id,
        parentType: actor.documentName,
        documentType: effect.documentName || 'ActiveEffect',
        location: AssetReport.Locations.ActorEffectImage,
        asset: icon,
      });
    }
  }

  // Add token attacher assets
  const tokenAttacherData = actor.token?.flags['token-attacher']?.prototypeAttached;
  if (tokenAttacherData) {
    for (const tile of (tokenAttacherData.Tile || [])) {
      if (tile?.img) {
        await data.AddAsset({
          id: actor.id,
          key: 'token.attacher.tile.img',
          parentID: actor.id,
          parentType: actor.documentName,
          documentType: actor.documentName,
          location: AssetReport.Locations.ActorTokenAttacherTile,
          asset: tile.img,
        });
      }
    }
    for (const token of (tokenAttacherData.Token || [])) {
      if (token?.img) {
        await data.AddAsset({
          id: actor.id,
          key: 'token.attacher.token.img',
          parentID: actor.id,
          parentType: actor.documentName,
          documentType: actor.documentName,
          location: AssetReport.Locations.ActorTokenAttacherToken,
          asset: token.img,
        });
      }
    }
    for (const drawing of (tokenAttacherData.Drawing || [])) {
      if (drawing?.texture) {
        await data.AddAsset({
          id: actor.id,
          key: 'token.attacher.drawing.texture',
          parentID: actor.id,
          parentType: actor.documentName,
          documentType: actor.documentName,
          location: AssetReport.Locations.ActorTokenAttacherDrawingTexture,
          asset: drawing.texture,
        });
      }
    }
  }

  return data;
}
