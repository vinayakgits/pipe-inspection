// THE PHOTO WITH ITS MARKS — a circle on a round pipe, a box on a tube, green or red. Tap a mark to choose it,
// pinch or +/- to zoom, drag to move. Every mark is a plain view, so it stays sharp at any zoom.
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Image, PanResponder, Pressable, Text, View } from 'react-native'

const COLOUR = { green: '#00c83c', red: '#ff2020' }
const MAX_ZOOM = 10
const SLOP = 8          // a finger that moves less than this is a tap
const REACH = 22        // a tap this near a mark's edge (screen points) still counts

/** The mark under a point of the photo, or the nearest one within reach. */
export function markAt(marks, x, y, reach) {
  let best = null
  let bestD = Infinity
  for (const m of marks) {
    const a = (-m.angle * Math.PI) / 180
    const dx = x - m.cx
    const dy = y - m.cy
    const u = Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) / (m.width / 2)
    const v = Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) / (m.height / 2)
    const inside = m.shape === 'round' ? Math.hypot(u, v) : Math.max(u, v)      // 1 = on its line
    const far = Math.max(0, inside - 1) * (Math.min(m.width, m.height) / 2)
    const d = inside <= 1 ? inside : 1 + far
    if (far <= reach && d < bestD) { best = m; bestD = d }
  }
  return best
}

const Mark = memo(function Mark({ m, k, line, chosen, numbered }) {
  const w = m.width * k
  const h = m.height * k
  const c = COLOUR[m.colour]
  const d = Math.max(w, h)
  const round = m.shape === 'round'
  // A circle squeezed to the ellipse: a rounded border alone is not an ellipse on every phone.
  const shape = round ? { width: d, height: d, borderRadius: d / 2, transform: [{ rotate: `${m.angle}deg` }, { scaleX: w / d }, { scaleY: h / d }] }
    : { width: w, height: h, transform: [{ rotate: `${m.angle}deg` }] }
  const sw = round ? d : w
  const sh = round ? d : h
  const at = { position: 'absolute', left: m.cx * k - sw / 2, top: m.cy * k - sh / 2 }
  const font = Math.min(w, h) * 0.34
  return (
    <>
      <View style={[at, shape, { borderWidth: line, borderColor: c, backgroundColor: m.colour === 'red' ? (m.answer ? 'rgba(255,32,32,0.12)' : 'rgba(255,32,32,0.30)') : 'transparent' }]} />
      {chosen ? <View style={[at, shape, { borderWidth: line * 2, borderColor: '#ffe100' }]} /> : null}
      {numbered ? (
        <Text allowFontScaling={false} style={{ position: 'absolute', left: m.cx * k - w, top: m.cy * k - font * 0.65, width: w * 2, textAlign: 'center', fontSize: font, lineHeight: font * 1.3, color: '#fff', fontWeight: '700',
          textShadowColor: '#000', textShadowRadius: Math.max(1, font / 5), textShadowOffset: { width: 0, height: 0 } }}>{m.number}{m.answer === 'wrong' ? '✗' : m.answer === 'correct' && m.colour === 'red' ? '✓' : ''}</Text>
      ) : null}
    </>
  )
})

export function MarkedPhoto({ src, width, height, marks, chosenId, onChoose }) {
  const [box, setBox] = useState(null)                        // the room on the screen
  const [view, setView] = useState({ s: 1, x: 0, y: 0 })     // zoom, and where the photo's corner is
  const now = useRef(view)
  const live = useRef({})
  const tapped = useRef(null)                                 // the mark the finger chose
  const k = box ? Math.min(box.w / width, box.h / height) : 0  // screen points per photo pixel, not zoomed

  const put = (s, x, y) => {
    if (!box) return
    s = Math.min(MAX_ZOOM, Math.max(1, s))
    const W = width * k * s
    const H = height * k * s
    // Inside the room when smaller than it (centred), otherwise never past its edges.
    x = W <= box.w ? (box.w - W) / 2 : Math.min(0, Math.max(box.w - W, x))
    y = H <= box.h ? (box.h - H) / 2 : Math.min(0, Math.max(box.h - H, y))
    now.current = { s, x, y }
    setView(now.current)
  }
  const zoomAt = (s, px, py) => {
    const o = now.current
    s = Math.min(MAX_ZOOM, Math.max(1, s))
    put(s, px - ((px - o.x) * s) / o.s, py - ((py - o.y) * s) / o.s)
  }
  // The room changes (the panel below grew, the phone was turned): the same place stays in the middle.
  const was = useRef(null)     // { box, k, src } the last time
  useEffect(() => {
    if (!box) return
    const b = was.current
    was.current = { box, k, src }
    if (!b || b.src !== src) { put(1, 0, 0); return }
    const o = now.current
    const midX = (b.box.w / 2 - o.x) / (b.k * o.s)
    const midY = (b.box.h / 2 - o.y) / (b.k * o.s)
    put(o.s, box.w / 2 - midX * k * o.s, box.h / 2 - midY * k * o.s)
  }, [box && box.w, box && box.h, src])   // eslint-disable-line react-hooks/exhaustive-deps

  // A mark chosen by a tap stays where it is; one chosen by the app (the next red) is brought into view, large enough to judge.
  useEffect(() => {
    const m = marks.find((x) => x.id === chosenId)
    if (!m || !box || tapped.current === m.id) return
    const o = now.current
    const size = Math.max(m.width, m.height) * k
    const cx = m.cx * k * o.s + o.x
    const cy = m.cy * k * o.s + o.y
    const seen = cx > 20 && cy > 20 && cx < box.w - 20 && cy < box.h - 20
    if (seen && size * o.s >= 44) return
    const s = Math.max(o.s, Math.min(MAX_ZOOM, 70 / size))
    put(s, box.w / 2 - m.cx * k * s, box.h / 2 - m.cy * k * s)
  }, [chosenId, box && box.w, box && box.h])   // eslint-disable-line react-hooks/exhaustive-deps

  live.current = { marks, onChoose, k, put, zoomAt }
  const pan = useMemo(() => {
    let start = null      // { x, y, px, py, moved, gap, s }
    let origin = { x: 0, y: 0 }
    const touches = (e) => (e.nativeEvent.touches || []).map((t) => ({ x: t.pageX - origin.x, y: t.pageY - origin.y }))
    const gapOf = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y)
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const n = e.nativeEvent
        origin = { x: n.pageX - n.locationX, y: n.pageY - n.locationY }
        start = { ...now.current, px: n.locationX, py: n.locationY, moved: false, gap: 0 }
      },
      onPanResponderMove: (e, g) => {
        if (!start) return
        const f = touches(e)
        if (f.length >= 2) {
          const mid = { x: (f[0].x + f[1].x) / 2, y: (f[0].y + f[1].y) / 2 }
          if (!start.gap) start = { ...now.current, gap: gapOf(f), mid, moved: true }
          const s = Math.min(MAX_ZOOM, Math.max(1, (start.s * gapOf(f)) / start.gap))
          live.current.put(s, mid.x - ((start.mid.x - start.x) * s) / start.s, mid.y - ((start.mid.y - start.y) * s) / start.s)
          return
        }
        if (start.gap) { start = { ...now.current, px: 0, py: 0, moved: true, gap: 0, dx: g.dx, dy: g.dy }; return }   // one finger lifted: go on dragging
        if (!start.moved && Math.hypot(g.dx, g.dy) < SLOP) return
        start.moved = true
        live.current.put(start.s, start.x + g.dx - (start.dx || 0), start.y + g.dy - (start.dy || 0))
      },
      onPanResponderRelease: () => {
        const { marks: all, onChoose: choose, k: per } = live.current
        if (start && !start.moved && per) {
          const o = now.current
          const scale = per * o.s
          const hit = markAt(all, (start.px - o.x) / scale, (start.py - o.y) / scale, REACH / scale)
          tapped.current = hit ? hit.id : null
          choose(hit)
        }
        start = null
      }
    })
  }, [])

  const numberFrom = 26 / (k * view.s || 1)      // photo pixels a mark needs before its number can be read
  const zoomedIn = view.s > 1.01
  return (
    <View style={{ flex: 1, backgroundColor: '#000', overflow: 'hidden' }} onLayout={(e) => { const l = e.nativeEvent.layout; setBox({ w: l.width, h: l.height }) }}>
      {box ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: width * k, height: height * k, transformOrigin: 'top left', transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.s }] }}>
          <Image source={{ uri: src }} resizeMethod="scale" style={{ width: width * k, height: height * k }} />
          {marks.map((m) => <Mark key={m.id} m={m} k={k} line={Math.max(0.4, Math.min(2 / view.s ** 0.7, Math.min(m.width, m.height) * k * 0.12))} chosen={m.id === chosenId} numbered={Math.min(m.width, m.height) >= numberFrom} />)}
        </View>
      ) : null}
      {/* Above the photo, so a finger's place is always counted from this corner. */}
      <View testID="photo" accessibilityLabel="Photo with the marked pipes. Tap a pipe." style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, touchAction: 'none' }} {...pan.panHandlers} />
      <View style={{ position: 'absolute', right: 10, bottom: 10, gap: 8 }}>
        {[['+', 1.8, 'Zoom in'], ['−', 1 / 1.8, 'Zoom out']].map(([text, by, label]) => (
          <Pressable key={text} accessibilityRole="button" accessibilityLabel={label} disabled={by < 1 && !zoomedIn} onPress={() => zoomAt(now.current.s * by, box.w / 2, box.h / 2)}
            style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.65)', borderWidth: 1, borderColor: '#777', opacity: by < 1 && !zoomedIn ? 0.4 : 1 }}>
            <Text style={{ color: '#fff', fontSize: 24, lineHeight: 28 }}>{text}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )
}
