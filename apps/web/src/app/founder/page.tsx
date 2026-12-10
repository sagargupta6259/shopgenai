import { redirect } from 'next/navigation';

export default function FounderRootRedirectPage() {
  redirect('/founder/login');
}
