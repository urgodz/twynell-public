import 'react-native-quick-crypto'; // регистрирует нативный crypto-движок
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { ActivityIndicator, View } from 'react-native';
import { SessionProvider, useSession } from './src/lib/session';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import WatchScreen from './src/screens/WatchScreen';
import AlbumScreen from './src/screens/AlbumScreen';
import ChatScreen from './src/screens/ChatScreen';

const Tab = createBottomTabNavigator();

const theme = {
  ...DefaultTheme,
  dark: true,
  colors: { ...DefaultTheme.colors, background: '#13101c', card: '#1d1730', text: '#fff', primary: '#ff6b9d', border: '#2a2140' },
};

function Root() {
  const { user, loading } = useSession();
  if (loading) return <View style={{ flex: 1, backgroundColor: '#13101c', justifyContent: 'center' }}><ActivityIndicator color="#ff6b9d" /></View>;
  if (!user) return <LoginScreen />;
  return (
    <Tab.Navigator screenOptions={{ headerStyle: { backgroundColor: '#1d1730' }, headerTintColor: '#ff6b9d', tabBarActiveTintColor: '#ff6b9d' }}>
      <Tab.Screen name="Главная" component={HomeScreen} />
      <Tab.Screen name="Просмотр" component={WatchScreen} />
      <Tab.Screen name="Альбом" component={AlbumScreen} />
      <Tab.Screen name="Чат" component={ChatScreen} />
    </Tab.Navigator>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <NavigationContainer theme={theme}>
        <Root />
      </NavigationContainer>
    </SessionProvider>
  );
}
