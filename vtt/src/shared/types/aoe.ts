export type AoeShape = 'circle' | 'rectangle' | 'triangle'

/**
 * Half a 5ft cell. When a circle/rectangle's origin is moved from a grid
 * intersection to the exact center of the occupied cell, every dimension
 * measured outward from that origin is widened by this much so the shape's
 * outer reach stays the same as it would starting from the cell's edge.
 */
export const AOE_SELF_ORIGIN_RANGE_BUMP_FT = 2.5
export type AoeBlendMode = 'normal' | 'multiply' | 'add'
export type AoeColor = 'yellow' | 'red' | 'blue' | 'dark-blue' | 'orange' | 'green' | 'purple'

/** Full AOE marker — stored in the Zustand store and sent over IPC. */
export interface AoeMarker {
  id: string
  shape: AoeShape
  color: AoeColor
  blendMode: AoeBlendMode
  opacity: number      // 0.1 – 1.0
  gridX: number        // grid-intersection column (snap point)
  gridY: number        // grid-intersection row
  rotation: number     // degrees; triangles: 45° steps, rects: 90° steps
  // Circle
  radiusFt: number
  // Rectangle
  widthFt: number
  heightFt: number
  // Triangle (isosceles, apex at snap point, opens downward before rotation)
  legFt: number        // straight distance apex → base ("range")
  baseFt: number       // width of the base
  /** Triangle only: snap apex to intersection corner, edge midpoint, or whichever is nearest. */
  alignTo: 'intersection' | 'center' | 'either'
  /**
   * Circle/rectangle only: snap the origin point to the nearest grid
   * intersection ("intersect", default/unchanged behavior) or to the exact
   * center of the nearest grid cell ("center" — e.g. a spell centered on self).
   */
  originAlign: 'intersect' | 'center'
}

/**
 * Effective circle/rectangle dimensions used wherever the shape is actually
 * consumed (rendering, hit-testing, affected-square math) — NOT stored state.
 * When origin-aligned to "center", radius/width/height are widened by
 * AOE_SELF_ORIGIN_RANGE_BUMP_FT so the shape's outer reach matches what the
 * user typed, measured from the edge of the occupied cell rather than its
 * center. The entered value itself is left untouched.
 */
export function getEffectiveAoeSizeFt(
  shape: string,
  originAlign: 'intersect' | 'center' | undefined,
  radiusFt: number, widthFt: number, heightFt: number,
): { radiusFt: number; widthFt: number; heightFt: number } {
  if (originAlign !== 'center') return { radiusFt, widthFt, heightFt }
  if (shape === 'circle') return { radiusFt: radiusFt + AOE_SELF_ORIGIN_RANGE_BUMP_FT, widthFt, heightFt }
  if (shape === 'rectangle') {
    return {
      radiusFt,
      widthFt: widthFt + AOE_SELF_ORIGIN_RANGE_BUMP_FT,
      heightFt: heightFt + AOE_SELF_ORIGIN_RANGE_BUMP_FT,
    }
  }
  return { radiusFt, widthFt, heightFt }
}

/** Configuration without placement coords — used for the panel and activeAoe state. */
export type AoeConfig = Omit<AoeMarker, 'id' | 'gridX' | 'gridY'>

export const AOE_COLORS: AoeColor[] = [
  'yellow', 'red', 'blue', 'dark-blue', 'orange', 'green', 'purple',
]

export const AOE_COLOR_LABELS: Record<AoeColor, string> = {
  yellow: 'Yellow', red: 'Red', blue: 'Blue', 'dark-blue': 'Dark Blue',
  orange: 'Orange', green: 'Green', purple: 'Purple',
}

export const AOE_COLOR_HEX: Record<AoeColor, string> = {
  yellow:      '#ffe040',
  red:         '#ff3030',
  blue:        '#3399ff',
  'dark-blue': '#1133bb',
  orange:      '#ff8800',
  green:       '#33cc55',
  purple:      '#aa33dd',
}

export const AOE_COLOR_NUM: Record<AoeColor, number> = {
  yellow:      0xffe040,
  red:         0xff3030,
  blue:        0x3399ff,
  'dark-blue': 0x1133bb,
  orange:      0xff8800,
  green:       0x33cc55,
  purple:      0xaa33dd,
}
