'use client';
// Code autofill (Cam 2026-12-05: "whenever a page asks for verification for something, can we have it be an
// autofill"). The one box every page uses for a one-time code: a single input (never split boxes, which phone
// autofill can't fill) marked one-time-code, so iOS and Android offer the code from Messages or Mail, and the
// iOS Passwords app offers an authenticator code. A whole code sends itself once; the page keeps its button.
// No look of its own: the page passes its own classes, so the Charcoal and Light looks stay as they are.
// The rules (what counts as whole, sending once) live in lib/code-input and are tested in scripts/code-autofill-test.ts.
import { forwardRef, useEffect, useImperativeHandle, useRef, type InputHTMLAttributes } from 'react';
import { autoSubmitGate, cleanCode, type CodeKind } from '@/lib/code-input';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode' | 'pattern' | 'autoComplete' | 'maxLength'> & {
  id: string;
  value: string;
  onChange: (code: string) => void;
  /** 'digits' (default): a 6-digit code. 'app': an authenticator code or a recovery code (xxxx-xxxx). */
  kind?: CodeKind;
  /** Called once with a whole code. Without it, the box's form is submitted (its own onSubmit runs). */
  onComplete?: (code: string) => void;
  /** A check is already on its way (or the code can't be used): nothing is sent by itself. */
  busy?: boolean;
  /** Android Chrome: read the texted code straight from the message (WebOTP), where the browser offers it. */
  webOtp?: boolean;
};

export const CodeInput = forwardRef<HTMLInputElement, Props>(function CodeInput(
  { id, name, value, onChange, kind = 'digits', onComplete, busy = false, webOtp = false, ...rest }, ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);
  const gate = useRef(autoSubmitGate());
  // Whether the last value came in whole (typed to the end, or pasted or filled exactly). A paste cut to fit is not.
  const whole = useRef(false);
  const latest = useRef({ onChange, onComplete });
  latest.current = { onChange, onComplete };

  const take = (raw: string) => {
    const r = cleanCode(raw, kind);
    whole.current = r.complete;
    latest.current.onChange(r.value);
  };

  // Runs after the page has the new value, so its own submit handler reads the code it shows.
  useEffect(() => {
    const complete = whole.current && cleanCode(value, kind).complete;
    if (!gate.current.offer(value, complete, busy)) return;
    if (latest.current.onComplete) latest.current.onComplete(value);
    else {
      // Safari before 16 (iOS 15) has no requestSubmit: do nothing there, the page's button still sends it.
      const f = inputRef.current?.form;
      if (f && typeof f.requestSubmit === 'function') f.requestSubmit();
    }
  }, [value, busy, kind]);

  // WebOTP: feature-detected, never waited on; stops when the box goes away.
  useEffect(() => {
    if (!webOtp || typeof window === 'undefined' || !('OTPCredential' in window) || !navigator.credentials) return;
    const ac = new AbortController();
    navigator.credentials
      .get({ otp: { transport: ['sms'] }, signal: ac.signal } as CredentialRequestOptions)
      .then(c => { const code = (c as unknown as { code?: string } | null)?.code; if (code && !ac.signal.aborted) take(code); })
      .catch(() => { /* not offered, cancelled or aborted: typing still works */ });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webOtp]);

  const app = kind === 'app';
  return (
    <input
      {...rest}
      ref={inputRef}
      id={id}
      name={name ?? id}
      type="text"
      value={value}
      onChange={e => take(e.target.value)}
      autoComplete="one-time-code"
      inputMode={app ? 'text' : 'numeric'}
      pattern={app ? '[0-9A-Za-z\\-]*' : '[0-9]*'}
      enterKeyHint="done"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
    />
  );
});
