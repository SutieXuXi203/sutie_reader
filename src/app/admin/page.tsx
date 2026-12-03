import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import AdminClient from './AdminClient';
import { getCurrentUser, verifySiteAccessToken } from '@/lib/server-auth';
import { getInitialAdminData } from '@/lib/adminCatalog';

export const maxDuration = 60;

export default async function AdminPage() {
  if (process.env.UNLOCK_PIN?.trim()) {
    const cookieStore = await cookies();
    const siteToken = cookieStore.get('site_access_token')?.value;
    if (!(await verifySiteAccessToken(siteToken))) {
      redirect('/unlock?callbackUrl=/admin');
    }
  }

  const user = await getCurrentUser();

  if (!user || user.role !== 'admin') {
    return <AdminClient hasInitialData={false} />;
  }

  const { initialPosts, initialTags } = await getInitialAdminData(user.id);

  return (
    <AdminClient
      initialPosts={initialPosts}
      initialTags={initialTags}
      hasInitialData
    />
  );
}
