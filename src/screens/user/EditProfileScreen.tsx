import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { palette, spacing, themedStyles, useDirection } from '../../theme';
import { AppText, Avatar, Button, ConfirmDialog, IconButton, Input, Notice, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { ApiError, EMAIL_MAX_LENGTH, NAME_MAX_LENGTH, suggestEmail, validateEmail, validateName } from '../../services/api';
import { EmailSuggestion } from '../../components/EmailSuggestion';
import { PhotoCropper } from '../../components/PhotoCropper';
import { RootStackParamList } from '../../types';

type Props = NativeStackScreenProps<RootStackParamList, 'EditProfile'>;

export default function EditProfileScreen({ navigation }: Props) {
  const { user, updateProfile } = useAuth();
  const { notify } = useFeedback();
  const { t } = useI18n();
  const { row, back } = useDirection();

  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  // Photo edits stay local until Save: string = new photo, null = removed.
  const [photo, setPhoto] = useState<string | null>(user?.avatarUrl ?? null);
  // A picked photo waiting in the round cropper.
  const [cropping, setCropping] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string; email?: string; currentPassword?: string }>({});
  const [formError, setFormError] = useState<string>();
  // A likely typo in a new email's domain, and the email the person was already warned about.
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);
  const [warnedEmail, setWarnedEmail] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Back with unsaved edits asks first; the pending leave action waits here.
  const [leaving, setLeaving] = useState<null | (() => void)>(null);
  const allowLeave = useRef(false);

  const dirtyNow = !!user && (name.trim() !== user.name || email.trim().toLowerCase() !== user.email || photo !== (user.avatarUrl ?? null));
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (!dirtyNow || allowLeave.current) return;
        e.preventDefault();
        setLeaving(() => () => navigation.dispatch(e.data.action));
      }),
    [navigation, dirtyNow]
  );

  if (!user) return null;

  const photoChanged = photo !== (user.avatarUrl ?? null);
  const dirty = dirtyNow;
  // Changing the sign-in email needs the current password.
  const emailChanged = email.trim().toLowerCase() !== user.email;

  // Opening the photo library needs no permission prompt. The system editor only crops in a
  // square, so the picked photo goes to our own round cropper instead.
  const pickPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const asset = result.canceled ? null : result.assets[0];
    if (asset) setCropping(asset.uri);
  };

  const onSave = async () => {
    const nameCode = validateName(name);
    const emailCode = validateEmail(email);
    const next = {
      name: nameCode ? t(`error.${nameCode}` as StringKey) : undefined,
      email: emailCode ? t(`error.${emailCode}` as StringKey) : undefined,
      currentPassword: emailChanged && !currentPassword ? t('error.current_password_required') : undefined,
    };
    setErrors(next);
    setFormError(undefined);
    if (next.name || next.email || next.currentPassword) return;
    // A likely typo in a changed email stops Save once; pressing again keeps it as typed.
    const suggestion = emailChanged ? suggestEmail(email) : null;
    if (suggestion && warnedEmail !== email) {
      setEmailSuggestion(suggestion);
      setWarnedEmail(email);
      return;
    }

    setSaving(true);
    try {
      await updateProfile({
        name: name.trim().replace(/\s+/g, ' '),
        email: email.trim(),
        avatarUrl: photoChanged ? photo : undefined,
        currentPassword: emailChanged ? currentPassword : undefined,
      });
      notify({ tone: 'success', message: t('editProfile.saved') });
      allowLeave.current = true;
      navigation.goBack();
    } catch (e) {
      setSaving(false);
      const field = e instanceof ApiError ? (e.code === 'email_taken' ? 'email' : e.details?.field) : undefined;
      if (field === 'name' || field === 'email' || field === 'currentPassword') setErrors({ [field]: apiErrorText(e, t) });
      else setFormError(apiErrorText(e, t));
    }
  };

  return (
    <Screen
      edges={['top', 'bottom']}
      footer={<Button title={t('prefs.save')} onPress={onSave} disabled={!dirty} loading={saving} />}
    >
      <View style={[styles.head, row]}>
        <IconButton icon={back} onPress={navigation.goBack} accessibilityLabel={t('common.back')} />
        <AppText variant="title" accessibilityRole="header" style={styles.flex}>
          {t('editProfile.title')}
        </AppText>
      </View>

      <View style={styles.photoBlock}>
        <Pressable
          onPress={pickPhoto}
          accessibilityRole="button"
          accessibilityLabel={t(photo ? 'profile.changePhoto' : 'profile.addPhoto')}
          style={({ pressed }) => (pressed ? { opacity: 0.75 } : null)}
        >
          <Avatar name={name || user.name} uri={photo ?? undefined} size={96} />
          <View style={styles.cameraBadge}>
            <Ionicons name="camera" size={16} color={palette.onTeal} />
          </View>
        </Pressable>
        <View style={[styles.photoActions, row]}>
          <Pressable onPress={pickPhoto} accessibilityRole="button" hitSlop={8}>
            <AppText variant="caption" color={palette.tealInk}>
              {t(photo ? 'profile.changePhoto' : 'profile.addPhoto')}
            </AppText>
          </Pressable>
          {photo ? (
            <Pressable onPress={() => setPhoto(null)} accessibilityRole="button" hitSlop={8}>
              <AppText variant="caption" color={palette.error}>
                {t('profile.removePhoto')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Input
        label={t('register.name')}
        icon="person-outline"
        value={name}
        onChangeText={(v) => {
          setName(v);
          setErrors((e) => ({ ...e, name: undefined }));
        }}
        onBlur={() => {
          const code = validateName(name);
          setErrors((e) => ({ ...e, name: code ? t(`error.${code}` as StringKey) : undefined }));
        }}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="name"
        maxLength={NAME_MAX_LENGTH}
        returnKeyType="next"
        raised
      />
      <Input
        label={t('common.email')}
        icon="mail-outline"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setEmailSuggestion(null);
          setErrors((e) => ({ ...e, email: undefined }));
        }}
        onBlur={() => {
          const code = validateEmail(email);
          setErrors((e) => ({ ...e, email: code ? t(`error.${code}` as StringKey) : undefined }));
          if (!code && emailChanged) setEmailSuggestion(suggestEmail(email));
        }}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        maxLength={EMAIL_MAX_LENGTH}
        returnKeyType="done"
        onSubmitEditing={onSave}
        hint={t('editProfile.emailHint')}
        raised
      />
      {!errors.email ? (
        <EmailSuggestion
          suggestion={emailSuggestion}
          insist={warnedEmail === email}
          onAccept={(fixed) => {
            setEmail(fixed);
            setEmailSuggestion(null);
          }}
        />
      ) : null}

      {emailChanged ? (
        <Input
          label={t('editProfile.currentPassword')}
          icon="lock-closed-outline"
          password
          value={currentPassword}
          onChangeText={(v) => {
            setCurrentPassword(v);
            setErrors((e) => ({ ...e, currentPassword: undefined }));
          }}
          error={errors.currentPassword}
          hint={errors.currentPassword ? undefined : t('editProfile.currentPasswordHint')}
          autoComplete="current-password"
          textContentType="password"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={onSave}
          raised
        />
      ) : null}

      {formError ? <Notice tone="error" message={formError} /> : null}

      <PhotoCropper
        uri={cropping}
        onCancel={() => setCropping(null)}
        onDone={(uri) => {
          setPhoto(uri);
          setCropping(null);
        }}
      />

      <ConfirmDialog
        visible={!!leaving}
        title={t('editProfile.discardTitle')}
        message={t('editProfile.discardMsg')}
        confirmLabel={t('editProfile.discard')}
        destructive
        cancelLabel={t('editProfile.keepEditing')}
        onCancel={() => setLeaving(null)}
        onConfirm={() => {
          const go = leaving;
          setLeaving(null);
          allowLeave.current = true;
          go?.();
        }}
      />
    </Screen>
  );
}

const styles = themedStyles(() => ({
  head: { alignItems: 'center', gap: spacing.md, minHeight: 44 },
  flex: { flex: 1, minWidth: 0 },
  photoBlock: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: palette.teal,
    borderWidth: 2,
    borderColor: palette.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoActions: { gap: spacing.lg, alignItems: 'center' },
}));
