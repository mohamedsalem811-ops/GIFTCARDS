import * as ScreenOrientation from 'expo-screen-orientation';
import { Dimensions, Platform, type ScaledSize } from 'react-native';

/**
 * Android phones stay upright; tablets and opened foldables turn freely.
 * iPhone and iPad need nothing here: the app's own settings already say the same.
 */
export function holdPhonesUpright(): void {
  if (Platform.OS !== 'android') return;
  const set = ({ width, height }: { width: number; height: number }) => {
    const small = Math.min(width, height) < 600;
    void (small ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP) : ScreenOrientation.unlockAsync()).catch(() => {});
  };
  set(Dimensions.get('screen'));
  // A foldable changes size when it opens or closes.
  Dimensions.addEventListener('change', ({ screen }: { screen: ScaledSize }) => set(screen));
}
