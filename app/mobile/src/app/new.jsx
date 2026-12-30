// A CASE'S FORM — details → Next → the camera → the photo is checked → the result.
// With ?id= it changes a pending case: Save keeps its photo, New photo takes another. &camera=1 opens the camera first.
import { useEffect, useState } from 'react'
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native'
import { Stack, router, useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Btn, Field, useNativeTheme } from '@xeplr/ui-factory/native'
import { factory } from '../lib/app.js'
import { AboveKeyboard } from '../parts/AboveKeyboard.jsx'
import { Choice } from '../parts/Choice.jsx'
import { TakePhoto } from '../parts/TakePhoto.jsx'

const FORM = 'pipe_case_edit'
const SHAPES = [{ id: 'round', name: 'Round' }, { id: 'square', name: 'Square' }, { id: 'rect', name: 'Rectangle' }]
const SIZES = [{ id: '10', name: '10%' }, { id: '15', name: '15%' }, { id: '20', name: '20%' }, { id: 'off', name: 'Off' }]
const EMPTY = { name: '', location: '', expectedShape: null, targetSize: '', sizeCheck: '10', notes: '' }

export default function CaseForm() {
  const t = useNativeTheme()
  const inset = useSafeAreaInsets()
  const { id, camera } = useLocalSearchParams()
  const [v, setV] = useState(id ? null : EMPTY)
  const [step, setStep] = useState(id && camera ? 'camera' : 'details')    // details, camera, checking
  const [error, setError] = useState(null)
  const set = (k) => (x) => setV((old) => ({ ...old, [k]: x }))

  useEffect(() => {
    if (!id) return
    factory.fetchRecord({ screen: FORM, id }).then((r) => setV({ ...r, name: r.name || '', location: r.location || '', notes: r.notes || '',
      targetSize: r.targetSize === null || r.targetSize === undefined ? '' : String(Number(r.targetSize)), sizeCheck: r.sizeCheck || '10' }), (e) => setError(e.message))
  }, [id])

  const sizeText = v ? String(v.targetSize).trim().replace(',', '.') : ''
  const sizeWrong = sizeText !== '' && !(Number(sizeText) > 0)
  const next = (to) => {
    if (sizeWrong) { setError('Target size must be a number, like 50'); return }
    setError(null)
    to()
  }

  // file: a new photo, or null to keep the one the case has.
  const save = async (file) => {
    setStep('checking'); setError(null)
    try {
      const photo = file ? (await factory.uploadFile(file, { screen: FORM, field: 'photo' })).path : v.photo
      const saved = await factory.onSave({ ...v, targetSize: sizeText === '' ? null : Number(sizeText), photo }, { screen: FORM, id: id || undefined })
      if (id) router.dismissTo(`/case/${encodeURIComponent(id)}`)
      else router.replace(`/case/${encodeURIComponent(saved.id)}`)
    } catch (e) {
      setError(e.status ? e.message : 'No answer from the server. Check the Wi-Fi. If the case is already in the list, open it there; otherwise try again.')
      setStep('details')
    }
  }

  const title = id ? 'Change details' : 'New inspection'
  if (step === 'camera' && v) return <><Stack.Screen options={{ title: 'Photo' }} /><TakePhoto onBack={() => setStep('details')} onPhoto={save} /></>
  if (step === 'checking') {
    return (
      <View style={{ flex: 1, backgroundColor: t.plane, justifyContent: 'center', padding: 24, gap: 14 }}>
        <Stack.Screen options={{ title: 'Checking the photo' }} />
        <ActivityIndicator size="large" color={t.accent} />
        <Text style={{ color: t.ink, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>Finding the pipes…</Text>
        <Text style={{ color: t.muted, textAlign: 'center', fontSize: 15 }}>This takes up to a minute. Please keep the app open.</Text>
      </View>
    )
  }

  const box = { borderWidth: 1, borderRadius: 10, borderColor: t.border, backgroundColor: t.field, color: t.ink, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, minHeight: 46 }
  const input = (k, more) => <TextInput style={box} value={v[k]} onChangeText={set(k)} placeholderTextColor={t.muted} maxLength={120} {...more} />
  return (
    <AboveKeyboard style={{ backgroundColor: t.plane }}>{(typing) => (<>
      <Stack.Screen options={{ title }} />
      {!v ? <Text style={{ padding: 16, color: error ? t.danger : t.muted }}>{error || 'Loading…'}</Text> : (
        <>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <Field label="Case name">{input('name', { placeholder: "Empty = today's date and time", accessibilityLabel: 'Case name' })}</Field>
            <Field label="Location">{input('location', { placeholder: 'e.g. Yard A, stack 3', accessibilityLabel: 'Location' })}</Field>
            <Field label="Expected shape" hint="Not chosen: the most common shape in the photo is taken as right.">
              <Choice label="Expected shape" options={SHAPES} value={v.expectedShape} onChange={(s) => set('expectedShape')(s === v.expectedShape ? null : s)} />
            </Field>
            <Field label="Target size (mm)" error={sizeWrong ? 'Type a number, like 50' : null}>{input('targetSize', { placeholder: 'e.g. 50', keyboardType: 'decimal-pad', accessibilityLabel: 'Target size in mm' })}</Field>
            <Field label="Red when the size is off by" hint="Pipes are compared with each other. One pushed inside looks smaller.">
              <Choice label="Size difference that is red" options={SIZES} value={v.sizeCheck} onChange={set('sizeCheck')} />
            </Field>
            <Field label="Notes">{input('notes', { multiline: true, maxLength: 1000, accessibilityLabel: 'Notes', style: [box, { minHeight: 80, textAlignVertical: 'top' }] })}</Field>
          </ScrollView>
          <View style={{ padding: typing ? 10 : 16, paddingBottom: typing ? 10 : 16 + inset.bottom, gap: 10, borderTopWidth: 1, borderTopColor: t.border, backgroundColor: t.surface }}>
            {error ? <Text accessibilityRole="alert" style={{ color: t.danger }}>{error}</Text> : null}
            {id ? (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Btn style={{ flex: 1 }} label="New photo" onPress={() => next(() => setStep('camera'))} />
                <Btn style={{ flex: 1 }} label="Save" variant="primary" onPress={() => next(() => save(null))} />
              </View>
            ) : <Btn label="Next: take the photo" variant="primary" onPress={() => next(() => setStep('camera'))} />}
          </View>
        </>
      )}
    </>)}</AboveKeyboard>
  )
}
