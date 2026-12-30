// THE RESULT — the photo with green and red marks. Tap a mark → Correct or Wrong. Then close the case, or keep it pending.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native'
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Btn, Pill, useNativeTheme } from '@xeplr/ui-factory/native'
import { factory } from '../../lib/app.js'
import { MarkedPhoto } from '../../parts/MarkedPhoto.jsx'

const DATA = 'pipe_case_phone'
const other = (c) => (c === 'red' ? 'green' : 'red')
const openReds = (marks) => marks.filter((m) => m.colour === 'red' && !m.answer)

export default function CaseResult() {
  const t = useNativeTheme()
  const inset = useSafeAreaInsets()
  const { id } = useLocalSearchParams()
  const [c, setCase] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [marks, setMarks] = useState([])
  const [chosenId, setChosen] = useState(null)
  const [error, setError] = useState(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const saving = useRef(Promise.resolve())      // answers are sent one after another
  const failed = useRef(false)

  const load = useCallback(async () => {
    try {
      const [rec, p, m] = await Promise.all([
        factory.fetchRecord({ screen: 'pipe_case_view', id }),
        factory.fetchRows({ screen: DATA, node: 'photo', id }),
        factory.fetchRows({ screen: DATA, node: 'marks', id })
      ])
      setCase(rec); setPhoto(p.rows[0] || null); setMarks(m.rows); setError(null)
    } catch (e) { setError(e.message) }
  }, [id])
  useFocusEffect(useCallback(() => { load() }, [load]))

  // Still being checked (the app was closed meanwhile, or someone else took the photo): look again.
  const checking = c && c.checkState === 'checking'
  useEffect(() => {
    if (!checking) return undefined
    const timer = setInterval(load, 4000)
    return () => clearInterval(timer)
  }, [checking, load])

  const closed = c && c.status === 'closed'
  const left = openReds(marks)
  const reds = marks.filter((m) => m.colour === 'red').length
  const chosen = marks.find((m) => m.id === chosenId) || null

  const answer = (m, say) => {
    const after = marks.map((x) => (x.id === m.id ? { ...x, answer: say, colour: say === 'wrong' ? other(x.firstColour) : x.firstColour } : x))
    setMarks(after)
    setError(null)
    // Straight on to the next red one, in number order.
    const rest = openReds(after)
    const following = m.colour === 'red' ? rest.find((x) => x.number > m.number) || rest[0] : null
    setChosen(following ? following.id : null)
    if (m.answer === say) return      // already saved so
    saving.current = saving.current
      .then(() => factory.pressButton({ screen: 'pipe_mark_check', button: say, id: m.id }))
      .catch(async (e) => { failed.current = true; await load(); setError(`Pipe ${m.number} was not saved: ${e.message}`) })
  }

  const close = async () => {
    setBusy(true); setError(null); failed.current = false
    try {
      await saving.current
      if (failed.current) throw new Error('An answer was not saved. Please check it, then close again.')
      if (left.length) await factory.pressButton({ screen: 'pipe_case_view', button: 'reds', id })
      await factory.pressButton({ screen: 'pipe_case_view', button: 'close', id })
      setChosen(null)
      await load()
    } catch (e) { await load(); setError(e.message) }
    setBusy(false); setAsking(false)
  }

  const again = async () => {
    setBusy(true); setError(null)
    try { await factory.onSave(await factory.fetchRecord({ screen: 'pipe_case_edit', id }), { screen: 'pipe_case_edit', id }) } catch (e) { setError(e.message) }
    await load(); setBusy(false)
  }

  if (!c) {
    return (
      <View style={{ flex: 1, backgroundColor: t.plane, padding: 24, gap: 14, justifyContent: 'center' }}>
        <Stack.Screen options={{ title: 'Result' }} />
        {error ? <><Text style={{ color: t.danger, textAlign: 'center' }}>Could not open it: {error}</Text><Btn label="Try again" onPress={load} /></> : <ActivityIndicator size="large" color={t.accent} />}
      </View>
    )
  }

  const row = { flexDirection: 'row', gap: 10 }
  const has = c.checkState === 'done' && marks.length > 0
  const old = has && photo && !photo.canTap      // checked before the phone app existed: no clean photo kept
  return (
    <View style={{ flex: 1, backgroundColor: t.plane }}>
      <Stack.Screen options={{ title: c.name || 'Result', headerRight: closed ? undefined : () => <Btn small variant="plain" label="Change" onPress={() => router.push(`/new?id=${encodeURIComponent(id)}`)} /> }} />
      <View style={{ paddingHorizontal: 16, paddingVertical: 10, gap: 6, backgroundColor: t.surface }}>
        <View style={{ ...row, flexWrap: 'wrap', gap: 8 }}>
          <Pill text={closed ? 'Closed' : 'Pending'} tone={closed ? 'success' : 'warning'} />
          {has ? <Pill text={`Red ${reds}`} tone="danger" /> : null}
          {has ? <Pill text={`Green ${marks.length - reds}`} tone="success" /> : null}
        </View>
        {photo && photo.warning ? <Text accessibilityRole="alert" style={{ color: t.danger, fontWeight: '600' }}>{photo.warning}</Text> : null}
        {has && photo && photo.sizeNote ? <Text style={{ color: t.tones.warning.fg }}>{photo.sizeNote}</Text> : null}
      </View>

      {has && photo && photo.src && !old
        ? <MarkedPhoto src={photo.src} width={photo.width} height={photo.height} marks={marks} chosenId={chosenId} onChoose={(m) => setChosen(m ? m.id : null)} />
        : (
          <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 14 }}>
            {checking ? <ActivityIndicator size="large" color={t.accent} /> : null}
            <Text style={{ color: t.ink, fontSize: 16, textAlign: 'center' }}>
              {checking ? 'The photo is being checked…' : old ? 'This case was checked before the phone app was made. Open it on the website to see its photo.' : c.checkNote || 'There is no checked photo yet.'}
            </Text>
            {closed || checking || (c.checkState === 'done' && !old) ? null : <Btn label="Check the photo again" variant="primary" busy={busy} onPress={again} />}
            {!closed && !checking ? <Btn label="Take another photo" onPress={() => router.push(`/new?id=${encodeURIComponent(id)}&camera=1`)} /> : null}
          </View>
        )}

      <View style={{ padding: 16, paddingBottom: 16 + inset.bottom, gap: 10, minHeight: 190 + inset.bottom, borderTopWidth: 1, borderTopColor: t.border, backgroundColor: t.surface }}>
        {error ? <Text accessibilityRole="alert" style={{ color: t.danger }}>{error}</Text> : null}
        {chosen ? (
          <>
            <View style={{ ...row, alignItems: 'center' }}>
              <Text style={{ flex: 1, color: t.ink, fontSize: 17, fontWeight: '700' }}>Pipe {chosen.number}: {chosen.shapeText}</Text>
              <Pill text={chosen.colour === 'red' ? 'Red' : 'Green'} tone={chosen.colour === 'red' ? 'danger' : 'success'} />
              <Pressable onPress={() => setChosen(null)} accessibilityRole="button" accessibilityLabel="Close this pipe" hitSlop={12}><Text style={{ color: t.muted, fontSize: 26, lineHeight: 28 }}>×</Text></Pressable>
            </View>
            <Text style={{ color: t.muted, fontSize: 15 }}>Program said {chosen.firstColour}: {chosen.reason}.{chosen.answer ? ` Your answer: ${chosen.answer}.` : ''}</Text>
            {closed ? null : (
              <View style={row}>
                <Btn style={{ flex: 1 }} label="✗ Wrong" variant="danger" onPress={() => answer(chosen, 'wrong')} />
                <Btn style={{ flex: 1 }} label="✓ Correct" variant="primary" onPress={() => answer(chosen, 'correct')} />
              </View>
            )}
          </>
        ) : closed ? <Text style={{ color: t.muted }}>{photo ? photo.next : ''}</Text> : has && !old ? (
          <>
            <Text style={{ color: t.muted, fontSize: 15 }}>{left.length ? `Tap a pipe to answer. ${left.length} red not answered yet.` : reds ? 'All red pipes are answered. Tap a green one if it is wrong, or close the case.' : 'No red pipes. Tap a green one if it is wrong, or close the case.'}</Text>
            {left.length ? <Btn label={`Check the red pipes one by one (${left.length})`} variant="primary" onPress={() => setChosen(left[0].id)} /> : null}
            <View style={row}>
              <Btn style={{ flex: 1 }} label="Keep pending" onPress={() => router.dismissTo('/')} />
              <Btn style={{ flex: 1.3 }} label="Correct, close case" variant={left.length ? 'secondary' : 'primary'} onPress={() => setAsking(true)} />
            </View>
          </>
        ) : null}
      </View>

      <Modal visible={asking} transparent animationType="fade" onRequestClose={() => { if (!busy) setAsking(false) }}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.6)' }}>
          <View style={{ padding: 20, borderRadius: 14, gap: 14, backgroundColor: t.surface }}>
            <Text style={{ color: t.ink, fontSize: 19, fontWeight: '700' }}>Is everything correct?</Text>
            <Text style={{ color: t.muted, fontSize: 16 }}>
              {left.length ? `${left.length} red pipes are not answered yet: they will be saved as correct, so they really are different. ` : ''}Every pipe you did not mark wrong is saved as correct. A closed case cannot be changed.
            </Text>
            <View style={row}>
              <Btn style={{ flex: 1 }} label="Go back" disabled={busy} onPress={() => setAsking(false)} />
              <Btn style={{ flex: 1 }} label="Close case" variant="primary" busy={busy} onPress={close} />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  )
}
