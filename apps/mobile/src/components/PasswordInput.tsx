import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { C } from '../theme'
import { Icon } from './Icon'
import { Input } from './ui'

/** Password field with a show/hide eye button (44 px target). */
export function PasswordInput({ value, onChangeText, labelledBy, isNew, invalid, onSubmitEditing, autoFocus }: {
  value: string; onChangeText: (v: string) => void; labelledBy: string; isNew?: boolean; invalid?: boolean
  onSubmitEditing?: () => void; autoFocus?: boolean
}) {
  const [show, setShow] = useState(false)
  return (
    <View>
      <Input accessibilityLabelledBy={labelledBy} value={value} onChangeText={onChangeText} secureTextEntry={!show} autoCapitalize="none" autoFocus={autoFocus}
        autoComplete={isNew ? 'new-password' : 'current-password'} textContentType={isNew ? 'newPassword' : 'password'} invalid={invalid}
        style={{ paddingRight: 54 }} onSubmitEditing={onSubmitEditing} returnKeyType="go" />
      <Pressable accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} onPress={() => setShow(!show)}
        style={{ position: 'absolute', right: 4, top: 3, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="eye" size={20} color={C.ink3} />
      </Pressable>
    </View>
  )
}
