import { AuthPage } from "../features/auth/components/AuthPage";

/** /login: sign in or register, then go to ?next= (a path on this site) or /. */
export function LoginRoute() {
  return <AuthPage />;
}
