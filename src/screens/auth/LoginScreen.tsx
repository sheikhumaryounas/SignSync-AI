import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList, UserRole } from '../../types';
import { palette, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Button, Chip, Input, Notice, Screen } from '../../components/ui';
import { LanguageToggle } from '../../components/LanguageToggle';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import { ApiError, EMAIL_MAX_LENGTH, PASSWORD_MAX_LENGTH, validateIdentifier } from '../../services/api';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../../services/api/mock/authMock';
import { AuthHeader } from './AuthHeader';
import { SUPPORT_EMAIL } from '../user/HelpSupportScreen';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

// Admin is not a demo chip: an admin types their own email and password and uses
// "Sign in as admin", which only lets an account with the admin role through.
const demoRoles: { role: UserRole; label: string }[] = [
  { role: 'deaf_mute', label: 'Deaf' },
  { role: 'blind_hearing', label: 'Blind' },
  { role: 'normal', label: 'Hearing' },
];

export default function LoginScreen({ navigation }: Props) {
  const { t } = useI18n();
  const { row, end } = useDirection();
  const auth = useAuth();
  const { haptic } = useFeedback();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  // Wrong credentials, lockout or network problems: not tied to one field.
  const [formError, setFormError] = useState<string>();
  // Which button shows the spinner: the normal sign-in or the admin one.
  const [submitting, setSubmitting] = useState<'user' | 'admin' | false>(false);
  const [showForgot, setShowForgot] = useState(false);

  const signIn = async (signInEmail: string, signInPassword: string, as: 'user' | 'admin' = 'user') => {
    setSubmitting(as);
    setFormError(undefined);
    try {
      // On success the root navigator swaps to the signed-in tree; this screen unmounts.
      await auth.login(signInEmail.trim(), signInPassword, as === 'admin' ? 'admin' : undefined);
    } catch (e) {
      const forbidden = e instanceof ApiError && e.code === 'forbidden';
      // Each button lets in only its own kind of account: say which button to use.
      if (forbidden && as === 'admin') setFormError(t('error.not_admin'));
      else if (forbidden && e.details?.validation === 'use_admin_signin') setFormError(t('error.use_admin_signin'));
      else setFormError(apiErrorText(e, t));
      // The error is only written on the form: a vibration tells a user who looked away.
      haptic('error');
      setSubmitting(false);
    }
  };

  // Both buttons use what the person typed; neither fills in credentials.
  const onSubmit = (as: 'user' | 'admin' = 'user') => {
    const emailCode = validateIdentifier(email);
    const pwMissing = !password;
    setEmailError(emailCode ? t(`error.${emailCode}` as StringKey) : undefined);
    setPasswordError(pwMissing ? t('error.password_required') : undefined);
    setFormError(undefined);
    if (!emailCode && !pwMissing) signIn(email, password, as);
  };

  const demoSignIn = (role: UserRole) => {
    const demo = DEMO_ACCOUNTS[role];
    setEmail(demo.email);
    setPassword(DEMO_PASSWORD);
    setEmailError(undefined);
    setPasswordError(undefined);
    setFormError(undefined);
    signIn(demo.email, DEMO_PASSWORD);
  };

  return (
    <Screen white edges={['top', 'bottom']} contentStyle={styles.content}>
      <AuthHeader onBack={navigation.canGoBack() ? navigation.goBack : undefined} right={<LanguageToggle />} />

      <View style={styles.title}>
        <AppText variant="display">{t('login.title')}</AppText>
        <AppText variant="bodySm" color={palette.ink2}>
          {t('login.subtitle')}
        </AppText>
      </View>

      <Input
        label={t('login.identifier')}
        icon="person-circle-outline"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          if (emailError) setEmailError(undefined);
          if (formError) setFormError(undefined);
        }}
        error={emailError}
        autoCapitalize="none"
        autoComplete="username"
        textContentType="username"
        autoCorrect={false}
        maxLength={EMAIL_MAX_LENGTH}
        returnKeyType="next"
      />
      <Input
        label={t('common.password')}
        icon="lock-closed-outline"
        password
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          if (passwordError) setPasswordError(undefined);
          if (formError) setFormError(undefined);
        }}
        error={passwordError}
        autoComplete="current-password"
        textContentType="password"
        autoCorrect={false}
        maxLength={PASSWORD_MAX_LENGTH}
        returnKeyType="go"
        onSubmitEditing={() => onSubmit()}
      />

      <Pressable onPress={() => setShowForgot((s) => !s)} hitSlop={12} style={[styles.forgot, { alignSelf: end }]} accessibilityRole="button">
        <AppText variant="caption" color={palette.tealInk} style={styles.link}>
          {t('login.forgot')}
        </AppText>
      </Pressable>
      {auth.signedOutReason && !formError ? <Notice tone="warning" message={t(`auth.${auth.signedOutReason}`)} /> : null}
      {/* No reset email until the backend is live: a real way to get help instead of a dead end. */}
      {showForgot ? (
        <View style={styles.forgotBox}>
          <Notice message={t('login.forgotInfo', { email: SUPPORT_EMAIL })} />
          <Button
            title={t('login.forgotEmail')}
            variant="ghost"
            icon="mail-outline"
            onPress={() =>
              Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('login.forgotSubject'))}`).catch(() => undefined)
            }
          />
        </View>
      ) : null}
      {formError ? <Notice tone="error" message={formError} /> : null}

      <Button title={t('login.submit')} loading={submitting === 'user'} disabled={!!submitting} onPress={() => onSubmit()} />
      <Button
        title={t('login.asAdmin')}
        variant="ghost"
        loading={submitting === 'admin'}
        disabled={!!submitting}
        onPress={() => onSubmit('admin')}
      />

      <View style={[styles.footer, row]}>
        <AppText variant="bodySm" color={palette.ink2}>
          {t('login.footer')}{' '}
        </AppText>
        <Pressable onPress={() => navigation.navigate('Register')} hitSlop={12} accessibilityRole="link">
          <AppText variant="bodySm" color={palette.tealInk} style={styles.link}>
            {t('login.footerLink')}
          </AppText>
        </Pressable>
      </View>

      {__DEV__ ? (
        <View style={styles.demo}>
          <AppText variant="label" align="center">
            {t('login.demo')}
          </AppText>
          <View style={styles.demoRow}>
            {demoRoles.map((d) => (
              <Chip key={d.role} label={d.label} onPress={() => demoSignIn(d.role)} />
            ))}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = themedStyles(() => ({
  content: { flexGrow: 1, gap: spacing.lg, paddingHorizontal: spacing.xl },
  title: { gap: spacing.xs, marginTop: spacing.sm },
  forgot: { marginTop: -spacing.sm },
  forgotBox: { gap: spacing.sm },
  link: { ...weight.semibold },
  footer: { justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' },
  demo: { marginTop: 'auto', gap: spacing.sm, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: palette.line2 },
  demoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
}));
