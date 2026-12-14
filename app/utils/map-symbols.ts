import { Icon } from 'ol/style.js'

// 32 단위 도안으로 지도와 표시 도구의 그림을 맞춘다.
const glyphs = {
  rail: '<rect x="9" y="6" width="14" height="17" rx="4"/><path d="M10 15h12M14 10h4M12 19h1m6 0h1m-7 4-3 3m9-3 3 3"/>',
  bus: '<rect x="9" y="7" width="14" height="16" rx="2"/><path d="M9 11h14M9 17h14M6 12v4m20-4v4M12 20h1m6 0h1M12 23v2m8-2v2"/>',
  food: '<path d="M11 8v16M8 8v5q0 3 3 3t3-3V8m8 16V8q-5 2-4 10h4"/>',
  cafe: '<path d="M8 13h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM21 13h1a3 3 0 0 1 0 6h-1M12 8v2m5-2v2M8 24h14"/>',
  shop: '<path d="M9 13h14l1 11H8zM13 15v-4a3 3 0 0 1 6 0v4"/>',
  health: '<path fill="white" stroke="none" d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z"/>',
  park: '<path d="m16 6 6 9h-3l5 6H8l5-6h-3zM16 21v5"/>',
  culture: '<path d="m7 13 9-6 9 6zM10 16v5m6-5v5m6-5v5M7 24h18"/>',
  school: '<path d="m6 13 10-5 10 5-10 5zM10 16v5q6 4 12 0v-5m4-3v7"/>',
  lodging: '<path d="M7 11v12m18 0v-5H7m10-1v-5h4q4 0 4 5"/><circle cx="12" cy="13" r="2"/>',
  pin: '<path d="M23 14c0 5-7 12-7 12S9 19 9 14a7 7 0 1 1 14 0Z"/><circle cx="16" cy="14" r="2"/>',
}

type Glyph = keyof typeof glyphs

function svg(content: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32">' + content + '</svg>',
  )
}

export function badge(name: Glyph, color: string) {
  const background = name === 'bus' ? '<rect x="1" y="1" width="30" height="30" rx="8"/>' : '<circle cx="16" cy="16" r="15"/>'

  return svg('<g fill="' + color + '" stroke="white" stroke-width="2">' + background
    + '</g><g fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + glyphs[name] + '</g>')
}

const symbols = new Map<string, Icon>()

export function symbol(name: Glyph, color: string) {
  const key = name + color
  const existing = symbols.get(key)

  if (existing) return existing
  const icon = new Icon({ src: badge(name, color), width: name === 'rail' ? 24 : 20 })

  symbols.set(key, icon)

  return icon
}

export function mapPin(color: string) {
  const src = svg('<ellipse cx="16" cy="29" rx="7" ry="2.5" fill="#11253a44"/>'
    + '<path d="M28 13C28 21 16 30 16 30S4 21 4 13a12 12 0 1 1 24 0Z" fill="' + color + '" stroke="white" stroke-width="2"/>'
    + '<circle cx="16" cy="13" r="4.6" fill="white"/>')

  return new Icon({ src, width: 34, anchor: [.5, .92], declutterMode: 'obstacle' })
}

const categories = new Map<string, [Glyph, string]>()

function category(name: Glyph, color: string, kinds: string[]) {
  for (const kind of kinds) categories.set(kind, [name, color])
}

category('food', '#d95418', ['restaurant', 'fast_food', 'food_court', 'bar', 'pub'])

category('cafe', '#995733', ['cafe', 'bakery', 'ice_cream'])

category('health', '#d93252', ['hospital', 'clinic', 'doctors', 'pharmacy', 'dentist'])

category('park', '#148050', ['park', 'garden', 'playground', 'nature_reserve', 'pitch'])

category('culture', '#7952ba', ['museum', 'townhall', 'gallery', 'theatre', 'arts_centre', 'library'])

category('school', '#3866b0', ['school', 'university', 'college', 'kindergarten'])

category('lodging', '#4758c4', ['hotel', 'hostel', 'motel', 'guest_house'])

export function placeSymbol(kind: string, shop: boolean) {
  const match = categories.get(kind)

  if (match) return symbol(...match)

  return shop || kind === 'mall' ? symbol('shop', '#b0418e') : symbol('pin', '#7453ab')
}
