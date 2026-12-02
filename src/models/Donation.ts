import mongoose, { Schema, Document } from 'mongoose';

export type DonationSource = 'macrodroid' | 'tasker' | 'sepay' | 'webhook';

export interface IDonation extends Document {
  dedupeHash: string;
  amount: number;
  note: string;
  description?: string;
  invoiceCode?: string;
  donorName?: string;
  donorMessage?: string;
  matchedKeyword: boolean;
  gateway: string;
  accountNumber: string;
  source: DonationSource;
  transactionTimeText: string;
  telegramSent: boolean;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DonationSchema = new Schema<IDonation>(
  {
    dedupeHash: {
      type: String,
      required: true,
      unique: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    note: {
      type: String,
      default: '',
      maxlength: 300,
    },
    description: {
      type: String,
      default: '',
      maxlength: 400,
    },
    invoiceCode: {
      type: String,
      default: '',
      maxlength: 16,
      index: true,
    },
    donorName: {
      type: String,
      default: '',
      maxlength: 80,
    },
    donorMessage: {
      type: String,
      default: '',
      maxlength: 160,
    },
    matchedKeyword: {
      type: Boolean,
      default: false,
    },
    gateway: {
      type: String,
      default: 'BIDV',
      maxlength: 32,
    },
    accountNumber: {
      type: String,
      default: '',
      maxlength: 32,
    },
    source: {
      type: String,
      // Chỉ SePay ghi mới; giữ giá trị cũ để bản ghi lịch sử vẫn hợp lệ (không cần migration)
      enum: ['macrodroid', 'tasker', 'sepay', 'webhook'],
      default: 'sepay',
    },
    transactionTimeText: {
      type: String,
      default: '',
      maxlength: 64,
    },
    telegramSent: {
      type: Boolean,
      default: false,
    },
    receivedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: true }
);

export const Donation =
  (mongoose.models.Donation as mongoose.Model<IDonation> | undefined) ||
  mongoose.model<IDonation>('Donation', DonationSchema);
