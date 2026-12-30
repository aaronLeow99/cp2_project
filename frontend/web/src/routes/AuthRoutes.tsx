import { AuthPage } from "../features/auth/components/AuthPage";
import { ForgotPasswordPage } from "../features/auth/components/ForgotPasswordPage";
import { ResetPasswordPage } from "../features/auth/components/ResetPasswordPage";
import { VerifyEmailPage } from "../features/auth/components/VerifyEmailPage";

/** /signup: the sign-in page in register mode. */
export function SignupRoute() {
  return <AuthPage initialMode="register" />;
}

/** /verify-email#token=...: confirm an email link, or ask for a new one. */
export function VerifyEmailRoute() {
  return <VerifyEmailPage />;
}

/** /forgot-password: ask for a password reset link. */
export function ForgotPasswordRoute() {
  return <ForgotPasswordPage />;
}

/** /reset-password#token=...: choose a new password. */
export function ResetPasswordRoute() {
  return <ResetPasswordPage />;
}
