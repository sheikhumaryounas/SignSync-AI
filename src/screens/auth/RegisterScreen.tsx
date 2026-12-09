import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { OutputLanguage, RootStackParamList } from '../../types';
import { palette, radius, shadow, spacing, useDirection, themedStyles, weight } from '../../theme';
import { AppText, Button, IconBadge, IconName, Input, Notice, Screen, SegmentedControl } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useFeedback } from '../../context/FeedbackContext';
import { apiErrorText, StringKey, useI18n } from '../../i18n';
import {
  ApiError,
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  passwordStrength,
  SelfRegisterRole,
  suggestEmail,
  validateEmail,
  validateName,
  validatePassword,
  validatePasswordConfirm,
  validatePhone,
} from '../../services/api';
import { AuthHeader } from './AuthHeader';
import { EmailSuggestion } from '../../components/EmailSuggestion';

type Props = NativeStackScreenProps<RootStackParamList, 'Register'>;

const roles: { role: SelfRegisterRole; icon: IconName; title: StringKey; who: StringKey; defaults: StringKey }[] = [
  { role: 'deaf_mute', icon: 'hand-left-outline', title: 'register.roleSign', who: 'register.roleSignWho', defaults: 'register.roleSignDefaults' },
  { role: 'blind_hearing', icon: 'volume-medium-outline', title: 'register.roleSpeak', who: 'register.roleSpeakWho', defaults: 'register.roleSpeakDefaults' },
  { role: 'normal', icon: 'keypad-outline', title: 'register.roleType', who: 'register.roleTypeWho', defaults: 'register.roleTypeDefaults' },
];

export default function RegisterScreen({ navigation }: Props) {
  const { row, start } = useDirection();
  const { t } = useI18n();
  const auth = useAuth();
  const { haptic } = useFeedback();
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  // Optional: SRS 3.2.1 lets an account be reached by email or phone.
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  // The password typed a second time; only checked here, never sent.
  const [confirm, setConfirm] = useState('');
  const [role, setRole] = useState<SelfRegisterRole>('deaf_mute');
  const [outputLanguage, setOutputLanguage] = useState<OutputLanguage>('bilingual');
  const [errors, setErrors] = useState<{ name?: string; email?: string; phone?: string; password?: string; confirm?: string; submit?: string }>({});
  const [emailTaken, setEmailTaken] = useState(false);
  // A likely typo in the email domain, and the email the person was already warned about.
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);
  const [warnedEmail, setWarnedEmail] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Hardware back on step 2 returns to step 1 instead of leaving the screen.
  useEffect(() => {
    return navigation.addListener('beforeRemove', (e) => {
      if (step === 2 && !submitting) {
        e.preventDefault();
        setStep(1);
      }
    });
  }, [navigation, step, submitting]);

  const msg = (code: string | null) => (code ? t(`error.${code}` as StringKey) : undefined);

  const onContinue = () => {
    const next = {
      name: msg(validateName(name)),
      email: msg(validateEmail(email)),
      phone: phone.trim() ? msg(validatePhone(phone)) : undefined,
      password: msg(validatePassword(password)),
      confirm: msg(validatePasswordConfirm(password, confirm)),
    };
    setErrors(next);
    setEmailTaken(false);
    if (next.name || next.email || next.phone || next.password || next.confirm) return;
    // A likely typo stops Continue once; pressing again keeps the email as typed.
    const suggestion = suggestEmail(email);
    if (suggestion && warnedEmail !== email) {
      setEmailSuggestion(suggestion);
      setWarnedEmail(email);
      return;
    }
    setStep(2);
  };

  const onCreate = async () => {
    setSubmitting(true);
    setErrors({});
    try {
      await auth.register({ name: name.trim().replace(/\s+/g, ' '), email: email.trim(), phone: phone.trim() || undefined, password, role, outputLanguage });
    } catch (e) {
      setSubmitting(false);
      // Only a failed submit vibrates, not the checks while typing.
      haptic('error');
      // EUC5 alt-flow 2.2: a registered email sends the user back with a Sign in option.
      if (e instanceof ApiError && (e.code === 'email_taken' || e.code === 'validation')) {
        setEmailTaken(e.code === 'email_taken');
        const field = e.code === 'email_taken' ? 'email' : (e.details?.field as 'name' | 'email' | 'phone' | 'password');
        setErrors({ [field ?? 'email']: apiErrorText(e, t) });
        setStep(1);
      } else {
        setErrors({ submit: apiErrorText(e, t) });
      }
    }
  };

  // Until the password meets the rules, the meter names the rule it is missing.
  const passwordCode = validatePassword(password);
  const strength = passwordCode ? Math.min(passwordStrength(password), 1) : passwordStrength(password);
  const strengthColor = strength >= 3 ? palette.success : strength === 2 ? palette.warning : palette.error;
  const strengthText = passwordCode ? t(`error.${passwordCode}` as StringKey) : t(`register.strength${strength}` as StringKey);

  // Check a field once the user leaves it, but only if they typed something.
  const checkOnBlur = (field: 'name' | 'email' | 'phone', code: string | null, value: string) => {
    if (value.trim()) setErrors((e) => ({ ...e, [field]: msg(code) }));
  };

  if (step === 1) {
    return (
      <Screen
        white
        edges={['top', 'bottom']}
        contentStyle={styles.content}
        footer={
          <>
            <Button title={t('register.continue')} onPress={onContinue} />
            <View style={[styles.footerRow, row]}>
              <AppText variant="bodySm" color={palette.ink2}>
                {t('register.footer')}{' '}
              </AppText>
              <Pressable onPress={() => navigation.navigate('Login')} hitSlop={12} accessibilityRole="link">
                <AppText variant="bodySm" color={palette.tealInk} style={styles.link}>
                  {t('register.footerLink')}
                </AppText>
              </Pressable>
            </View>
          </>
        }
      >
        <AuthHeader onBack={navigation.goBack} right={<StepLabel n={1} />} />
        <Progress step={1} />
        <View style={styles.title}>
          <AppText variant="display">{t('register.title1')}</AppText>
          <AppText variant="bodySm" color={palette.ink2}>
            {t('register.subtitle1')}
          </AppText>
        </View>

        <Input
          label={t('register.name')}
          icon="person-outline"
          value={name}
          onChangeText={(v) => {
            setName(v);
            setErrors((e) => ({ ...e, name: undefined }));
          }}
          onBlur={() => checkOnBlur('name', validateName(name), name)}
          error={errors.name}
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
          maxLength={NAME_MAX_LENGTH}
          returnKeyType="next"
        />
        <View style={styles.gapSm}>
          <Input
            label={t('common.email')}
            icon="mail-outline"
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              setEmailTaken(false);
              setEmailSuggestion(null);
              setErrors((e) => ({ ...e, email: undefined }));
            }}
            onBlur={() => {
              checkOnBlur('email', validateEmail(email), email);
              if (!validateEmail(email)) setEmailSuggestion(suggestEmail(email));
            }}
            error={errors.email}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            maxLength={EMAIL_MAX_LENGTH}
            returnKeyType="next"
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
          {emailTaken ? (
            <Pressable onPress={() => navigation.navigate('Login')} hitSlop={8} style={{ alignSelf: start }} accessibilityRole="link">
              <AppText variant="caption" color={palette.tealInk} style={styles.link}>
                {t('error.email_taken_action')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
        <Input
          label={t('register.phone')}
          icon="call-outline"
          value={phone}
          onChangeText={(v) => {
            setPhone(v);
            setErrors((e) => ({ ...e, phone: undefined }));
          }}
          onBlur={() => checkOnBlur('phone', validatePhone(phone), phone)}
          error={errors.phone}
          hint={errors.phone ? undefined : t('register.phoneHint')}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={20}
          returnKeyType="next"
        />
        <View style={styles.gapSm}>
          <Input
            label={t('common.password')}
            icon="lock-closed-outline"
            password
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              // A changed password makes an old "do not match" out of date.
              setErrors((e) => ({ ...e, password: undefined, confirm: undefined }));
            }}
            error={errors.password}
            autoComplete="new-password"
            textContentType="newPassword"
            autoCorrect={false}
            maxLength={PASSWORD_MAX_LENGTH}
            returnKeyType="next"
          />
          {password && !errors.password ? (
            <View style={styles.gapSm} accessibilityLiveRegion="polite">
              <View style={styles.meter}>
                {[0, 1, 2, 3].map((i) => (
                  <View key={i} style={[styles.bar, { backgroundColor: i < strength ? strengthColor : palette.line }]} />
                ))}
              </View>
              <AppText variant="caption" color={strengthColor}>
                {strengthText}
              </AppText>
            </View>
          ) : null}
        </View>
        <Input
          label={t('register.confirmPassword')}
          icon="lock-closed-outline"
          password
          value={confirm}
          onChangeText={(v) => {
            setConfirm(v);
            setErrors((e) => ({ ...e, confirm: undefined }));
          }}
          onBlur={() => {
            if (confirm) setErrors((e) => ({ ...e, confirm: msg(validatePasswordConfirm(password, confirm)) }));
          }}
          error={errors.confirm}
          hint={confirm && confirm === password ? t('register.passwordsMatch') : undefined}
          hintTone="success"
          autoComplete="new-password"
          textContentType="newPassword"
          autoCorrect={false}
          autoCapitalize="none"
          maxLength={PASSWORD_MAX_LENGTH}
          returnKeyType="done"
          onSubmitEditing={onContinue}
        />
      </Screen>
    );
  }

  return (
    <Screen
      edges={['top', 'bottom']}
      contentStyle={styles.content}
      footer={<Button title={t('register.submit')} loading={submitting} onPress={onCreate} />}
    >
      <AuthHeader onBack={() => setStep(1)} right={<StepLabel n={2} />} />
      <Progress step={2} />
      <View style={styles.title}>
        <AppText variant="title">{t('register.title2')}</AppText>
        <AppText variant="bodySm" color={palette.ink2}>
          {t('register.subtitle2')}
        </AppText>
      </View>

      <View style={styles.roles} accessibilityRole="radiogroup">
        {roles.map((r) => {
          const on = r.role === role;
          return (
            <Pressable
              key={r.role}
              onPress={() => setRole(r.role)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, selected: on }}
              accessibilityLabel={`${t(r.title)}, ${t(r.who)}. ${t(r.defaults)}`}
              style={[styles.role, row, on ? styles.roleOn : null]}
            >
              <IconBadge icon={r.icon} tone={on ? 'teal' : 'navy'} />
              <View style={styles.roleText}>
                <AppText variant="heading">{t(r.title)}</AppText>
                <AppText variant="caption">{t(r.who)}</AppText>
                <AppText variant="caption" color={palette.tealInk} style={{ ...weight.medium }}>
                  {t(r.defaults)}
                </AppText>
              </View>
              <View style={[styles.radio, on ? styles.radioOn : null]} />
            </Pressable>
          );
        })}
      </View>

      <View style={styles.gapSm}>
        <AppText variant="label">{t('register.outputLanguage')}</AppText>
        <SegmentedControl<OutputLanguage>
          accessibilityLabel={t('register.outputLanguage')}
          value={outputLanguage}
          onChange={setOutputLanguage}
          options={[
            { value: 'english', label: t('register.langEnglish') },
            { value: 'urdu', label: t('register.langUrdu'), urdu: true },
            { value: 'bilingual', label: t('register.langBoth') },
          ]}
        />
      </View>
      {errors.submit ? <Notice tone="error" message={errors.submit} /> : null}
    </Screen>
  );
}

function StepLabel({ n }: { n: 1 | 2 }) {
  const { t } = useI18n();
  return <AppText variant="caption">{t('register.step', { n })}</AppText>;
}

function Progress({ step }: { step: 1 | 2 }) {
  return (
    <View style={styles.progress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.progressBar, styles.progressOn]} />
      <View style={[styles.progressBar, step === 2 ? styles.progressOn : null]} />
    </View>
  );
}

const styles = themedStyles(() => ({
  content: { flexGrow: 1, gap: spacing.lg, paddingHorizontal: spacing.xl },
  title: { gap: spacing.xs },
  gapSm: { gap: spacing.sm },
  link: { ...weight.semibold },
  footerRow: { justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' },
  meter: { flexDirection: 'row', gap: spacing.xs },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  progress: { flexDirection: 'row', gap: 6, marginTop: -spacing.sm },
  progressBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: palette.line },
  progressOn: { backgroundColor: palette.teal },
  roles: { gap: spacing.md },
  role: {
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: 1.5,
    borderColor: 'transparent',
    boxShadow: shadow.card,
  },
  roleOn: { borderColor: palette.teal, backgroundColor: palette.tealTint },
  roleText: { flex: 1, gap: 1 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: palette.outline, backgroundColor: palette.surface },
  radioOn: { borderWidth: 6, borderColor: palette.teal },
}));
