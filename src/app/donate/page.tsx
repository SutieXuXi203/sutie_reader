import type { Metadata } from 'next';
import { getSiteUrl } from '@/lib/siteUrl';
import { DEFAULT_DONATE_NOTE } from '@/lib/vietqr';
import { DonateClient, type DonateBankInfo } from './DonateClient';

export const metadata: Metadata = {
  title: 'Donate · Lubu Corp',
  description:
    'Ủng hộ duy trì máy chủ và tiếp sức dịch truyện cho Lubu Corp (Sutie Reader) qua mã VietQR BIDV.',
};

const DONATE_BANK_INFO: DonateBankInfo = {
  bankCode: 'BIDV',
  bankName: 'BIDV',
  branch: 'PGD Xuân La',
  accountName: 'DO DINH MANH',
  accountNumber: '96247GHX7B',
  defaultNote: DEFAULT_DONATE_NOTE,
  qrImageSrc: '/donate/vietqr-bidv.png',
};

export default function DonatePage() {
  const siteUrl = getSiteUrl();
  return <DonateClient bankInfo={DONATE_BANK_INFO} siteUrl={siteUrl} />;
}
