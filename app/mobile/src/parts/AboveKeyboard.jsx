// KEEPS A PAGE ABOVE THE KEYBOARD.
// Some Android phones make the page smaller by themselves when the keyboard opens, others (and iPhones) do not.
// React Native's KeyboardAvoidingView with "height" then takes the keyboard off twice. Here the page is measured:
// only the part the keyboard really covers is left free. children(open): open is true while the keyboard is there.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Keyboard, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export function AboveKeyboard({ style, children }) {
  const inset = useSafeAreaInsets()
  const statusBar = Platform.OS === 'android' ? inset.top : 0   // Android measures a view from below the status bar
  const page = useRef(null)
  const top = useRef(null)            // where the keyboard starts on the screen; null = closed
  const [open, setOpen] = useState(false)
  const [covered, setCovered] = useState(0)

  const measure = useCallback(() => {
    if (top.current === null || !page.current) { setCovered(0); return }
    page.current.measureInWindow((x, y, width, height) => {
      if (top.current !== null) setCovered(Math.max(0, Math.round(y + height + statusBar - top.current)))
    })
  }, [statusBar])

  useEffect(() => {
    const ios = Platform.OS === 'ios'
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => { top.current = e.endCoordinates.screenY; setOpen(true); measure() })
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => { top.current = null; setOpen(false); setCovered(0) })
    return () => { show.remove(); hide.remove() }
  }, [measure])

  // The outer view is the page as the phone sized it; it is measured again whenever the phone changes it.
  return (
    <View ref={page} collapsable={false} onLayout={measure} style={[{ flex: 1 }, style]}>
      <View style={{ flex: 1, paddingBottom: covered }}>{children(open)}</View>
    </View>
  )
}
