// THIS APP, ON A PHONE — its name, the server, and the calls every page makes.
//
// The pages are this app's own (src/app), because the result needs a photo whose marks can be tapped and
// @xeplr/ui-factory has no such control. The records, rules and buttons are the website's: the same screens
// on the server (api/screens/pipe_case, pipe_mark), so both always follow the same rules.
import Constants from 'expo-constants'
import { authFetch, authFetchFile } from '@xeplr/ui-account/native'
import { createFactoryApi } from '@xeplr/ui-factory/model'

export const APP_NAME = 'Pipe Inspection'

/**
 * The server this build is for — EXPO_PUBLIC_SERVER_URL, written in when the
 * app is built (eas.json). Set, the app goes there and asks for no address.
 * Empty (Expo Go while developing), the address is typed on the sign-in
 * screen, starting from this computer's own web app (port 19150) —
 * `start_all.ps1 -Phone` starts it so the phone can reach it.
 */
export const BUILT_IN_SERVER = process.env.EXPO_PUBLIC_SERVER_URL || ''

export function devServer() {
  const host = Constants.expoConfig && Constants.expoConfig.hostUri ? Constants.expoConfig.hostUri.split(':')[0] : null
  return process.env.NODE_ENV !== 'production' && host ? `http://${host}:19150` : ''
}

// The calls, signed with the session's tokens; they read the server's address
// when they are made, so one is enough.
export const factory = createFactoryApi({ fetch: authFetch, fetchFile: authFetchFile, base: '/api' })
