import { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { useSession } from '../lib/session';

export default function LoginScreen() {
  const { login, register } = useSession();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [invite, setInvite] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<string | null>(null);

  async function submit() {
    setError('');
    try {
      if (mode === 'login') await login(email, password);
      else { const r = await register(email, password, name, invite || undefined); if (r.inviteCode) setCreated(r.inviteCode); }
    } catch (e) { setError((e as Error).message); }
  }

  return (
    <View style={s.wrap}>
      <Text style={s.title}>2Date 💞</Text>
      {mode === 'register' && <TextInput style={s.input} placeholder="Имя" placeholderTextColor="#9a8" value={name} onChangeText={setName} />}
      <TextInput style={s.input} placeholder="Email" placeholderTextColor="#9a8" autoCapitalize="none" value={email} onChangeText={setEmail} />
      <TextInput style={s.input} placeholder="Пароль" placeholderTextColor="#9a8" secureTextEntry value={password} onChangeText={setPassword} />
      {mode === 'register' && <TextInput style={s.input} placeholder="Код приглашения (если есть)" placeholderTextColor="#9a8" value={invite} onChangeText={setInvite} />}
      {!!error && <Text style={s.err}>{error}</Text>}
      {!!created && <Text style={s.invite}>Код для партнёра: {created}</Text>}
      <TouchableOpacity style={s.btn} onPress={submit}><Text style={s.btnText}>{mode === 'login' ? 'Войти' : 'Регистрация'}</Text></TouchableOpacity>
      <TouchableOpacity onPress={() => setMode(mode === 'login' ? 'register' : 'login')}>
        <Text style={s.link}>{mode === 'login' ? 'Создать аккаунт' : 'У меня есть аккаунт'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#13101c', padding: 24, justifyContent: 'center', gap: 12 },
  title: { color: '#ff6b9d', fontSize: 36, textAlign: 'center', marginBottom: 12 },
  input: { backgroundColor: '#1d1730', color: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#3a2f55' },
  btn: { backgroundColor: '#ff6b9d', borderRadius: 12, padding: 14, alignItems: 'center' },
  btnText: { color: '#13101c', fontWeight: '700' },
  link: { color: '#b388ff', textAlign: 'center', marginTop: 8 },
  err: { color: '#ff6b9d' },
  invite: { color: '#b388ff', textAlign: 'center' },
});
