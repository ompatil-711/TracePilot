import { useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import {
  authProblem,
  EMAIL_MAX,
  emailProblem,
  newPasswordProblem,
  PASSWORD_MAX,
  safeNext,
} from "../auth/auth-logic";
import { useLogin, useSession, useSignup } from "../auth/session";
import { LogoTile } from "../components/Logo";
import { ServerStatus } from "../wake/ServerStatus";
import { useWake } from "../wake/WakeProvider";

const INPUT =
  "mt-1 h-11 w-full rounded-md border border-rule-strong bg-paper px-3 text-[15px] text-ink";

interface FieldProps {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  maxLength: number;
  error: string | null;
  help?: string;
}

function Field({
  id,
  label,
  type = "text",
  value,
  onChange,
  autoComplete,
  maxLength,
  error,
  help,
}: FieldProps) {
  const isPassword = type === "password";
  const [shown, setShown] = useState(false);
  const describedBy = [help ? `${id}-help` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div>
      <label htmlFor={id} className="block text-[13px] text-ink-soft">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={isPassword && shown ? "text" : type}
          value={value}
          autoComplete={autoComplete}
          maxLength={maxLength}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          spellCheck={isPassword ? false : undefined}
          autoCapitalize={isPassword ? "off" : undefined}
          className={isPassword ? `${INPUT} pr-20` : INPUT}
        />
        {isPassword ? (
          <button
            type="button"
            onClick={() => setShown((current) => !current)}
            aria-pressed={shown}
            aria-controls={id}
            aria-label="Show password"
            className="absolute top-1/2 right-1.5 mt-0.5 h-8 -translate-y-1/2 rounded px-3 text-[13px] text-ink-soft hover:text-ink"
          >
            {shown ? "Hide" : "Show"}
          </button>
        ) : null}
      </div>
      {help ? (
        <p id={`${id}-help`} className="mt-1 text-[12px] text-ink-soft">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-[13px] text-signal">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function AuthShell({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  const { phase } = useWake();
  return (
    <section className="page py-12 sm:py-16">
      <div className="mx-auto max-w-md">
        <LogoTile className="mb-6 size-14" />
        <h1 className="text-[clamp(28px,3vw,36px)] text-ink">{title}</h1>
        <p className="mt-2 text-[15px] text-ink-soft">{lead}</p>
        {phase !== "ready" ? (
          <div className="pill mt-4">
            <ServerStatus />
          </div>
        ) : null}
        <div className="card mt-6 p-5 sm:p-6">{children}</div>
      </div>
    </section>
  );
}

function useServerReady(): boolean {
  return useWake().phase === "ready";
}

function SubmitButton({
  busy,
  busyLabel,
  label,
}: {
  busy: boolean;
  busyLabel: string;
  label: string;
}) {
  const ready = useServerReady();
  return (
    <button type="submit" disabled={busy || !ready} className="btn btn-primary disabled:opacity-60">
      {!ready ? "Waiting for the server…" : busy ? busyLabel : label}
    </button>
  );
}

function useSignedInRedirect(): string | null {
  const { phase } = useWake();
  const [params] = useSearchParams();
  const session = useSession(phase === "ready");
  return session.data ? safeNext(params.get("next")) : null;
}

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const idle = params.get("reason") === "idle";
  const signedIn = useSignedInRedirect();
  const login = useLogin();
  const ready = useServerReady();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState(false);

  if (signedIn && !login.isPending) return <Navigate to={signedIn} replace />;

  const emailError = submitted ? emailProblem(email) : null;
  const passwordError = submitted && !password ? "Enter your password." : null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!ready || emailProblem(email) || !password) return;
    login.mutate(
      { email: email.trim(), password },
      { onSuccess: () => void navigate(next, { replace: true }) },
    );
  }

  return (
    <AuthShell title="Log in" lead="See your projects, issues and API keys.">
      {idle ? (
        <p
          role="status"
          className="mb-4 rounded-md border border-rule bg-sheet px-3 py-2 text-[14px]"
        >
          You were logged out after 1 hour without activity. Please log in again.
        </p>
      ) : null}
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <Field
          id="login-email"
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          maxLength={EMAIL_MAX}
          error={emailError}
        />
        <Field
          id="login-password"
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          maxLength={PASSWORD_MAX}
          error={passwordError}
        />
        {login.isError ? (
          <p role="alert" className="text-[14px] text-signal">
            {authProblem(login.error)}
          </p>
        ) : null}
        <SubmitButton busy={login.isPending} busyLabel="Logging in…" label="Log in" />
      </form>
      <p className="mt-5 text-[14px] text-ink-soft">
        Have an invite?{" "}
        <Link to="/signup" className="link text-ink">
          Create an account
        </Link>
        . No account? The{" "}
        <Link to="/demo" className="link text-ink">
          demo
        </Link>{" "}
        shows the whole dashboard.
      </p>
    </AuthShell>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const signedIn = useSignedInRedirect();
  const signup = useSignup();
  const ready = useServerReady();
  const [inviteCode, setInviteCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState(false);

  if (signedIn && !signup.isPending) return <Navigate to={signedIn} replace />;

  const inviteError = submitted && inviteCode.trim().length < 8 ? "Enter your invite code." : null;
  const emailError = submitted ? emailProblem(email) : null;
  const passwordError = submitted ? newPasswordProblem(password) : null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (!ready) return;
    if (inviteCode.trim().length < 8 || emailProblem(email) || newPasswordProblem(password)) return;
    signup.mutate(
      { inviteCode: inviteCode.trim(), email: email.trim(), password },
      { onSuccess: () => void navigate("/app", { replace: true }) },
    );
  }

  return (
    <AuthShell title="Create an account" lead="TracePilot is invite-only for now.">
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <Field
          id="signup-invite"
          label="Invite code"
          value={inviteCode}
          onChange={setInviteCode}
          autoComplete="off"
          maxLength={128}
          error={inviteError}
        />
        <Field
          id="signup-email"
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          maxLength={EMAIL_MAX}
          error={emailError}
        />
        <Field
          id="signup-password"
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          maxLength={PASSWORD_MAX}
          error={passwordError}
          help="At least 10 characters. A short sentence works well."
        />
        {signup.isError ? (
          <p role="alert" className="text-[14px] text-signal">
            {authProblem(signup.error)}
          </p>
        ) : null}
        <SubmitButton
          busy={signup.isPending}
          busyLabel="Creating account…"
          label="Create account"
        />
      </form>
      <p className="mt-5 text-[14px] text-ink-soft">
        Already have an account?{" "}
        <Link to="/login" className="link text-ink">
          Log in
        </Link>
      </p>
    </AuthShell>
  );
}
