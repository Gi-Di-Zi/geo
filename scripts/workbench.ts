// 웹과 같은 Vue 화면과 분석 함수를 인터넷 없이 여는 한 파일로 묶는다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { parse, compileScript } from 'vue/compiler-sfc'
import { build } from 'esbuild'

const read = (path: string) => readFileSync(path, 'utf8')

const result = await build({
  entryPoints: ['app/workbench/standalone.ts'], bundle: true, write: false, minify: true,
  outfile: 'workbench.js', format: 'iife', platform: 'browser', target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'false', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
  plugins: [{
    name: 'workbench-components',
    setup(builder) {
      builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
        const { descriptor, errors } = parse(read(path), { filename: path })

        if (errors.length) throw errors[0]
        const script = compileScript(descriptor, { id: path.split('/').pop()!, inlineTemplate: true })

        return { contents: script.content, loader: 'ts', resolveDir: dirname(path) }
      })
      builder.onLoad({ filter: /\.topojson$/ }, ({ path }) => ({ contents: read(path), loader: 'text' }))
    },
  }],
})

const js = result.outputFiles.find(f => f.path.endsWith('.js'))!.text.replace(/<\/script/gi, '<\\/script')
const css = result.outputFiles.find(f => f.path.endsWith('.css'))!.text
const licenses = ['vue/LICENSE', 'proj4/LICENSE.md', 'ol/LICENSE.md', 'fflate/LICENSE', 'zod/LICENSE', 'rbush/LICENSE', 'quickselect/LICENSE', 'wkt-parser/LICENSE.md', 'mgrs/license.md']
const notices = licenses.map(path => path.split('/')[0] + '\n' + read('node_modules/' + path)).join('\n\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')

mkdirSync('public', { recursive: true })

writeFileSync('public/geo-workbench.html', `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:">
<title>Geo · 내 데이터로 지도 만들기</title><style>${read('app/assets/main.css')}\n${css}</style></head>
<body><script type="application/json" id="geo-snapshot"></script><main class="wrap" id="app"></main><details class="wrap"><summary>라이선스</summary><pre>${notices}</pre></details><script>${js}</script></body></html>`)
