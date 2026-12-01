import AdminClient from './AdminClient';
import { getCurrentUser } from '@/lib/server-auth';
import { getInitialAdminData } from '@/lib/adminCatalog';

export const maxDuration = 60;

export default async function AdminPage() {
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
