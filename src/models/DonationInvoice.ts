import mongoose, { Schema, Document } from 'mongoose';

export type DonationInvoiceStatus = 'pending' | 'paid';

export interface IDonationInvoice extends Document {
  code: string;
  accessTokenHash: string;
  donorName: string;
  donorMessage: string;
  userId: string;
  amount: number;
  transferContent: string;
  status: DonationInvoiceStatus;
  paidAmount: number;
  paidAt: Date | null;
  donationId?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const DonationInvoiceSchema = new Schema<IDonationInvoice>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 16,
    },
    accessTokenHash: {
      type: String,
      required: true,
    },
    donorName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    donorMessage: {
      type: String,
      default: '',
      trim: true,
      maxlength: 160,
    },
    userId: {
      type: String,
      default: '',
      index: true,
    },
    amount: {
      type: Number,
      default: 0,
      min: 0,
    },
    transferContent: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
    },
    status: {
      type: String,
      enum: ['pending', 'paid'],
      default: 'pending',
      index: true,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    donationId: {
      type: Schema.Types.ObjectId,
      ref: 'Donation',
      default: null,
    },
  },
  { timestamps: true }
);

export const DonationInvoice =
  (mongoose.models.DonationInvoice as mongoose.Model<IDonationInvoice> | undefined) ||
  mongoose.model<IDonationInvoice>('DonationInvoice', DonationInvoiceSchema);
