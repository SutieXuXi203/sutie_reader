import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import ProductsClient from './ProductsClient';
import { getCurrentUser, verifySiteAccessToken } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export default async function ProductsPage() {
  if (process.env.UNLOCK_PIN?.trim()) {
    const cookieStore = await cookies();
    const siteToken = cookieStore.get('site_access_token')?.value;
    if (!(await verifySiteAccessToken(siteToken))) {
      redirect('/unlock?callbackUrl=/products');
    }
  }

  const user = await getCurrentUser();
  if (!user || user.role !== 'admin') {
    redirect('/');
  }

  return <ProductsClient />;
}
