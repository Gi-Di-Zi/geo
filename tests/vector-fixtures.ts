import { zip } from '@mapbox/shp-write'
import initSqlJs from 'sql.js'

export async function shpExample() {
  return zip<'arraybuffer'>({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { id: '001', name: 'park' }, geometry: { type: 'Point', coordinates: [127, 38] } }],
  }, { outputType: 'arraybuffer', compression: 'DEFLATE', types: { point: 'places' } })
}

function point(srs: number, x: number, y: number) {
  const bytes = new Uint8Array(8 + 32 + 21)
  const view = new DataView(bytes.buffer)

  bytes.set([71, 80, 0, 3])
  view.setInt32(4, srs, true)

  for (const [index, n] of [x, x, y, y].entries()) view.setFloat64(8 + index * 8, n, true)
  bytes[40] = 1
  view.setUint32(41, 1, true)
  view.setFloat64(45, x, true)
  view.setFloat64(53, y, true)

  return bytes
}

export async function packageExample(labels = ['2026', '2025'], srs = 5186, headerSrs = srs) {
  const SQL = await initSqlJs()
  const db = new SQL.Database()

  try {
    db.run(`PRAGMA application_id=0x47504b47;
      CREATE TABLE gpkg_geometry_columns (table_name TEXT, column_name TEXT, srs_id INTEGER);
      CREATE TABLE gpkg_spatial_ref_sys (srs_id INTEGER, organization TEXT, organization_coordsys_id INTEGER);`)
    db.run("INSERT INTO gpkg_spatial_ref_sys VALUES (?, 'EPSG', ?)", [srs, srs])

    for (const [i, name] of labels.entries()) {
      const table = '"' + name.replaceAll('"', '""') + '"'

      db.run('CREATE TABLE ' + table + ' (id TEXT, name TEXT, geom BLOB)')
      db.run('INSERT INTO ' + table + ' VALUES (?, ?, ?)', ['001', 'park', point(headerSrs, 200000 + i * 100, 600000)])
      db.run("INSERT INTO gpkg_geometry_columns VALUES (?, 'geom', ?)", [name, srs])
    }

    return new Uint8Array(db.export()).buffer
  } finally {
    db.close()
  }
}
