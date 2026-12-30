// One of a few, as buttons side by side: [{ id, name }].
import { Pressable, Text, View } from 'react-native'
import { useNativeTheme } from '@xeplr/ui-factory/native'

export function Choice({ options, value, onChange, label }) {
  const t = useNativeTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = o.id === value
        return (
          <Pressable key={o.id} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.name} onPress={() => onChange(o.id)}
            style={({ pressed }) => ({ flexGrow: 1, minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1,
              borderColor: on ? t.accent : t.border, backgroundColor: on ? t.accent : t.field, opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ color: on ? t.accentInk : t.ink, fontSize: 15, fontWeight: '600' }}>{o.name}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
