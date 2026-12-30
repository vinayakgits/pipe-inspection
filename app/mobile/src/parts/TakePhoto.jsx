// THE CAMERA — opens by itself after Next. Take a photo (or choose one), look at it, use it or take it again.
// onPhoto(file): what an upload takes — { name, type, bytes() } on a phone (Expo's fetch sends a file's bytes,
// not its address), a File in a browser.
import { useEffect, useRef, useState } from 'react'
import { Image, Linking, Platform, Text, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as ImagePicker from 'expo-image-picker'
import { File as PhoneFile } from 'expo-file-system'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Btn, useNativeTheme } from '@xeplr/ui-factory/native'

export function TakePhoto({ onPhoto, onBack }) {
  const t = useNativeTheme()
  const inset = useSafeAreaInsets()
  const [permission, ask] = useCameraPermissions()
  const camera = useRef(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [torch, setTorch] = useState(false)
  const [taken, setTaken] = useState(null)      // { uri, type }
  const [error, setError] = useState(null)

  // The phone's own question comes up by itself; the button below is for a person who said no.
  const mayAsk = Boolean(permission && !permission.granted && permission.canAskAgain)
  useEffect(() => { if (mayAsk) ask() }, [mayAsk])   // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (work) => {
    setBusy(true); setError(null)
    try { await work() } catch (e) { setError(e.message || 'That did not work. Try again.') }
    setBusy(false)
  }
  const shoot = () => run(async () => {
    const p = await camera.current.takePictureAsync({ quality: 0.85 })
    setTorch(false)
    setTaken({ uri: p.uri, type: 'image/jpeg' })
  })
  const choose = () => run(async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.9 })
    if (!r.canceled) setTaken({ uri: r.assets[0].uri, type: r.assets[0].mimeType === 'image/png' ? 'image/png' : 'image/jpeg' })
  })
  const use = () => run(async () => {
    const name = `photo-${Date.now()}.${taken.type === 'image/png' ? 'png' : 'jpg'}`
    if (Platform.OS !== 'web') { onPhoto({ name, type: taken.type, bytes: () => new PhoneFile(taken.uri).bytes() }); return }
    const blob = await (await fetch(taken.uri)).blob()
    onPhoto(new File([blob], name, { type: taken.type }))
  })

  const allowed = permission && permission.granted
  const note = { color: '#fff', textAlign: 'center', fontSize: 16 }
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ flex: 1 }}>
        {taken
          ? <Image source={{ uri: taken.uri }} resizeMode="contain" style={{ flex: 1 }} accessibilityLabel="The photo you took" />
          : allowed
            ? <CameraView ref={camera} style={{ flex: 1 }} facing="back" enableTorch={torch} onCameraReady={() => setReady(true)} onMountError={(e) => setError(e.message || 'The camera could not start')} />
            : (
              <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16 }}>
                <Text style={note}>{!permission ? 'Starting the camera…' : 'The camera is needed to photograph the pipes.'}</Text>
                {permission ? <Btn label="Allow the camera" variant="primary" onPress={() => (permission.canAskAgain ? ask() : Linking.openSettings())} /> : null}
              </View>
            )}
      </View>
      <View style={{ padding: 16, paddingBottom: 16 + inset.bottom, gap: 12, backgroundColor: t.surface }}>
        <Text style={{ color: error ? t.danger : t.muted, textAlign: 'center', fontSize: 14 }} accessibilityRole={error ? 'alert' : undefined}>
          {error || (taken ? 'Are all the pipe ends in the photo, and sharp?' : 'Stand straight in front of the pipe ends. Keep the whole stack in the photo.')}
        </Text>
        {taken ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn style={{ flex: 1 }} label="Take again" disabled={busy} onPress={() => { setTaken(null); setReady(false) }} />
            <Btn style={{ flex: 1 }} label="Use this photo" variant="primary" busy={busy} onPress={use} />
          </View>
        ) : (
          <>
            {allowed ? <Btn label="Take photo" variant="primary" disabled={!ready} busy={busy} onPress={shoot} /> : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn style={{ flex: 1 }} label="Back" disabled={busy} onPress={onBack} />
              <Btn style={{ flex: 1 }} label="Gallery" disabled={busy} onPress={choose} />
              {allowed && Platform.OS !== 'web' ? <Btn style={{ flex: 1 }} label={torch ? 'Light off' : 'Light'} pressed={torch} disabled={busy} onPress={() => setTorch(!torch)} /> : null}
            </View>
          </>
        )}
      </View>
    </View>
  )
}
