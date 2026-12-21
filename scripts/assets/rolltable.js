import { AssetData } from './data.js';
import AssetReport from '../asset-report.js';

/**
 * Extract assets from the given roll table
 * @param {RollTable|ClientDocumentMixin} table - The table to extract assets from.
 * @return {AssetData}
 */
export async function ExtractRollTableAssets(table) {
  const data = new AssetData({
    id: table?.id || '',
    name: table?.name || '',
    documentType: table?.documentName || 'Unknown',
  });

  if (!table) {
    return data;
  }

  if (table.img) {
    await data.AddAsset({
      id: table.id,
      key: 'img',
      parentID: table.id,
      parentType: table.documentName,
      documentType: table.documentName,
      location: AssetReport.Locations.RollTableImage,
      asset: table.img,
    });
  }

  const results = [];

  if (table.results?.size) {
    results.push(...Array.from(table.results.values()));
  }

  for (const tableResult of results) {
    const img = tableResult?.img;
    if (img) {
      await data.AddAsset({
        id: tableResult.id,
        key: 'result.img',
        parentID: table.id,
        parentType: table.documentName,
        documentType: tableResult.documentName || 'TableResult',
        location: AssetReport.Locations.RollTableResultImage,
        asset: img,
      });
    }
  }

  return data;
}
