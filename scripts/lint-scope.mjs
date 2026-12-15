import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

const files = [
  'scripts/transit-data.ts',
  'scripts/destination-data.ts',
  'tests/directions/transit.test.ts',
  'shared/directions/network.ts',
  'shared/directions/search.ts',
  'shared/directions/addresses.ts',
  'shared/directions/transit.ts',
  'shared/directions/road.ts',
  'shared/directions/active.ts',
  'shared/directions/walk.ts',
  'shared/directions/walk-router.ts',
  'app/pages/map.vue',
  'app/layouts/default.vue',
  'app/components/SiteCredits.vue',
  'app/components/DirectionsMap.client.vue',
  'app/utils/journey-style.ts',
  'app/utils/walk-style.ts',
  'app/utils/area-comparison.ts',
  'app/utils/walk-conditions.ts',
  'app/utils/walk-tiles.ts',
  'app/components/AreaComparison.vue',
  'app/components/WalkLayers.vue',
  'app/utils/map-symbols.ts',
  'app/utils/map-zoom.ts',
  'app/utils/directions-base.ts',
  'app/components/PlaceField.vue',
  'app/components/TripFinder.vue',
  'app/components/WalkPlanner.vue',
  'app/components/TripEvidence.vue',
  'app/components/JourneyList.vue',
  'app/components/ArrivalBoard.vue',
  'shared/directions/arrivals.ts',
  'shared/directions/boards.ts',
  'tests/directions/arrivals.test.ts',
  'server/routes/mcp.ts',
  'server/utils/jobs.ts',
  'server/utils/stage.ts',
  'server/utils/catalog.ts',
  'server/utils/upload-storage.ts',
  'server/utils/job-files.ts',
  'server/utils/standalone-archive.ts',
  'server/middleware/conversion-worker.ts',
  'server/services/link/reference-updates.ts',
  'server/services/link/access.ts',
  'server/services/link/jobs.ts',
  'server/api/jobs.post.ts',
  'server/api/stage.ts',
  'server/api/jobs/[id]/files/[...path].get.ts',
  'server/api/jobs/[id]/download/[output].ts',
  'server/api/jobs/[id]/site.get.ts',
  'server/api/jobs/[id]/info.get.ts',
  'shared/conversion.ts',
  'shared/upload-retention.ts',
  'shared/recommend.ts',
  'shared/snippets.ts',
  'shared/standalone.ts',
  'server/utils/service-expiry.ts',
  'server/utils/bundle-check.ts',
  'server/routes/svc/[...path].ts',
  'server/plugins/service-sweep.ts',
  'server/plugins/ephemeral-sweep.ts',
  'server/utils/ephemeral.ts',
  'server/api/jobs/capabilities.get.ts',
  'app/pages/index.vue',
  'app/pages/qgis.vue',
  'app/pages/ai.vue',
  'app/components/CopyButton.vue',
  'app/components/FlowSteps.vue',
  'app/pages/viz/upload.vue',
  'app/pages/viz/[category]/[format]/[[step]].vue',
  'app/pages/notes.vue',
  'app/components/NoteRefs.vue',
  'app/components/VisitAnalytics.vue',
  'app/utils/page-head.ts',
  'app/utils/visit-analytics.ts',
  'app/utils/notes.ts',
  'shared/concept-notes.ts',
  'tests/notes/concept-notes.test.ts',
  'app/utils/projects.ts',
  'app/note-figs/vector-tiles.vue',
  'app/note-figs/lod-standards.vue',
  'app/note-figs/xml-gml-citygml.vue',
  'app/note-figs/xyz.vue',
  'app/note-figs/crs-kinds.vue',
  'app/note-figs/dem-dsm.vue',
  'app/note-figs/quantized-mesh.vue',
  'app/note-figs/pg2b3dm.vue',
  'app/note-figs/dggs.vue',
  'app/utils/note-topics.ts',
  'scripts/pipeline.ts',
  'scripts/standalone-lib.ts',
  'scripts/qgis-plugins.ts',
  'scripts/qgis-dev.ts',
  'scripts/test-qgis.ts',
  'server/plugins/link-reference.ts',
  'server/services/link/data-dir.ts',
  'server/routes/qgis/[file].get.ts',
  'scripts/lint-scope.mjs',
  'scripts/lint-scope.test.mjs',
  'tests/viz/mcp-app.test.ts',
  'tests/viz/mcp-app-host.ts',
  'tests/viz/recommend.test.ts',
  'tests/viz/page-head.test.ts',
  'tests/viz/portfolio.test.ts',
  'tests/viz/visit-analytics.test.ts',
  'tests/viz/project-readiness.test.ts',
  'tests/viz/delivery.test.ts',
  'tests/viz/snippets.test.ts',
  'tests/link/reference-updates.test.ts',
  'tests/link/location-resolve.test.ts',
  'tests/link/jobs.test.ts',
]

const options = process.argv.slice(2)

for (const option of options) {
  if (option !== '--fix') throw new Error(`Unsupported lint option: ${option}`)
}

for (const file of files) {
  if (!statSync(join(root, file)).isFile()) throw new Error(`Required lint input is not a file: ${file}`)
}

const result = spawnSync(process.execPath, [join(root, 'node_modules/oxlint/bin/oxlint'), '--config', join(root, '.oxlintrc.json'), '--deny-warnings', ...options, ...files], { cwd: root, stdio: 'inherit' })

if (result.error) throw result.error

if (result.signal) throw new Error(`Oxlint stopped by ${result.signal}`)

process.exit(result.status ?? 1)
