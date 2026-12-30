// THE LIST — every inspection, pending ones first. "New inspection" starts one; a tap opens one.
import { useCallback, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native'
import { Stack, router, useFocusEffect } from 'expo-router'
import { useSession, signOut } from '@xeplr/ui-account/native'
import { Btn, Pill, useNativeTheme } from '@xeplr/ui-factory/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { APP_NAME, factory } from '../lib/app.js'
import { Choice } from '../parts/Choice.jsx'

const FILTERS = [{ id: 'pending', name: 'Pending' }, { id: 'closed', name: 'Closed' }, { id: 'all', name: 'All' }]

export default function Inspections() {
  const t = useNativeTheme()
  const inset = useSafeAreaInsets()
  const { user } = useSession()
  const [filter, setFilter] = useState('pending')
  const [list, setList] = useState(null)      // { rows, counts }
  const [error, setError] = useState(null)
  const [pulling, setPulling] = useState(false)
  const asked = useRef(0)

  const load = useCallback(async () => {
    const mine = ++asked.current
    try {
      const out = await factory.fetchRows({ screen: 'pipe_case_list', node: 'cases', filter })
      if (mine === asked.current) { setList(out); setError(null) }
    } catch (e) {
      if (mine === asked.current) setError(e.message)
    }
  }, [filter])
  useFocusEffect(useCallback(() => { load() }, [load]))

  const counts = (list && list.counts) || {}
  return (
    <View style={{ flex: 1, backgroundColor: t.plane }}>
      <Stack.Screen options={{ title: APP_NAME, headerRight: () => <Btn small variant="plain" label="Sign out" onPress={() => { signOut(); router.replace('/login') }} /> }} />
      <View style={{ padding: 16, paddingBottom: 8 }}>
        <Choice options={FILTERS.map((f) => ({ ...f, name: counts[f.id] === undefined ? f.name : `${f.name} ${counts[f.id]}` }))} value={filter} onChange={setFilter} />
        {error ? <Text accessibilityRole="alert" style={{ color: t.danger, marginTop: 10 }}>Could not read the list: {error}</Text> : null}
      </View>
      <FlatList
        data={(list && list.rows) || []}
        keyExtractor={(c) => String(c.id)}
        contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
        refreshing={pulling}
        onRefresh={async () => { setPulling(true); await load(); setPulling(false) }}
        ListEmptyComponent={list
          ? <Text style={{ color: t.muted, textAlign: 'center', marginTop: 40, fontSize: 16 }}>{filter === 'closed' ? 'No closed inspections yet.' : 'Nothing here. Press New inspection to start.'}</Text>
          : error ? <Btn label="Try again" onPress={load} /> : <ActivityIndicator style={{ marginTop: 40 }} color={t.accent} />}
        renderItem={({ item: c }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${c.name}`} onPress={() => router.push(`/case/${encodeURIComponent(c.id)}`)}
            style={({ pressed }) => ({ padding: 14, borderRadius: 12, borderWidth: 1, borderColor: t.border, backgroundColor: t.surface, opacity: pressed ? 0.7 : 1 })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text numberOfLines={1} style={{ flex: 1, color: t.ink, fontSize: 17, fontWeight: '700' }}>{c.name}</Text>
              <Pill text={c.statusText} tone={c.statusTone} />
            </View>
            <Text style={{ color: t.muted, marginTop: 4 }}>{c.whenText}</Text>
            <Text style={{ color: c.redCount ? t.danger : t.muted, marginTop: 2 }}>{c.resultText}</Text>
          </Pressable>
        )} />
      <View style={{ padding: 16, paddingBottom: 16 + inset.bottom, borderTopWidth: 1, borderTopColor: t.border, backgroundColor: t.surface }}>
        <Btn label="+ New inspection" variant="primary" onPress={() => router.push('/new')} />
        {user ? <Text style={{ color: t.muted, fontSize: 12, textAlign: 'center', marginTop: 8 }}>Signed in as {user.name || user.email}</Text> : null}
      </View>
    </View>
  )
}
