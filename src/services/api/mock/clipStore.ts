import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';

/**
 * Copies a picked reference clip into the app's documents folder and returns its new address.
 * The picker's address can stop working once the picker closes, so the clip itself must be
 * kept for it to be "added to the dataset" (SRS EUC9). The backend will upload it instead.
 * On the web there is no app folder; the picked address is kept as it is.
 */
export async function keepClip(sourceUri: string, fileName: string): Promise<string> {
  if (Platform.OS === 'web') return sourceUri;
  const folder = new Directory(Paths.document, 'reference-clips');
  folder.create({ idempotent: true });
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, '_');
  const target = new File(folder, `${Date.now().toString(36)}_${safe}`);
  await new File(sourceUri).copy(target);
  return target.uri;
}
