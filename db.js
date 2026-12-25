import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

export const DEFAULT_CATEGORIES = [
  'Earrings',
  'Hair Accessories',
  'Dresses',
  'Sarees',
  'Ladies Clothing',
  'Cosmetics',
  'Jewellery',
  'Handbags',
  'Bangles',
  'Stationery',
  'Sanitary',
];

export async function ensureStoreSettings() {
  let setting = await prisma.storeSetting.findUnique({ where: { id: 'default' } });
  if (!setting) {
    setting = await prisma.storeSetting.create({
      data: {
        id: 'default',
        name: 'RR FASHIONS',
        tagline: 'Ladies Fancy • Sarees • Cosmetics • Jewellery • Stationery & Sanitary',
        phone: '+91 98765 43210',
        address: 'Main Bazaar Road, Fashion Street',
        gstNumber: '',
        currency: '₹',
        defaultTaxPercent: 0,
        geminiApiKey: process.env.GEMINI_API_KEY || '',
        nextInvoiceNumber: 1001,
        categories: DEFAULT_CATEGORIES,
      },
    });
  }
  return setting;
}
