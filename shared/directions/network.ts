import { z } from 'zod'

export const coordinates = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)])

export type Coordinates = z.infer<typeof coordinates>

export type Approach = { track: number; stations: string[]; travelSeconds: number[]; heading: string }

export type Board = { kind: 'bus'; stopId: string; line?: string; order?: number }
  | { kind: 'rail'; line: string; approaches: Approach[] }

export type Place = { name: string; shortName?: string; point: Coordinates; detail?: string; board?: Board }

const stop = z.object({ name: z.string().min(1), point: coordinates, code: z.string(), stopId: z.string().regex(/^\d{9}$/).optional() })

const line = z.object({
  name: z.string().min(1), kind: z.enum(['rail', 'bus']),
  stops: z.array(z.int().nonnegative()).min(2),
  firstOrder: z.int().nonnegative().optional(),
  track: z.int().min(0).max(6).optional(),
  times: z.array(z.int().positive()),
})

export const networkSchema = z.object({
  stops: z.array(stop).min(2), lines: z.array(line).min(1),
}).refine(net => net.lines.every(l => l.times.length === l.stops.length - 1 && l.stops.every(id => id < net.stops.length)))

export type Network = z.infer<typeof networkSchema>

export type Line = Network['lines'][number]

export type Stop = Network['stops'][number]

export function metres(a: Coordinates, b: Coordinates) {
  const longitudeScale = Math.cos((a[1] + b[1]) * Math.PI / 360)

  return Math.round(111195 * Math.hypot((a[0] - b[0]) * longitudeScale, a[1] - b[1]))
}

export const networkFile = 'seoul-transit-v2.json'
