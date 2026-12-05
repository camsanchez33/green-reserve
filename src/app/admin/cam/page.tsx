import CamSignIn from './CamSignIn';

// AW-1: the owner's sign-in. The owner app's launch (?source=app) with a live owner session never reaches this page:
// the admin layout redirects it to /admin first (OWNER-DOOR-IN-APP + OPEN-SMOOTH; see src/middleware.ts).
export default function CamSignInPage() {
  return <CamSignIn />;
}
