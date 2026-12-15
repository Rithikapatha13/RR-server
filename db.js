import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'store-db.json');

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

function createSeedData() {
  const now = new Date();
  const daysAgo = (d) => new Date(now.getTime() - d * 86400000).toISOString();

  return {
    storeInfo: {
      name: 'RR FASHIONS',
      tagline: 'Ladies Fancy • Sarees • Cosmetics • Jewellery • Stationery & Sanitary',
      phone: '+91 98765 43210',
      address: 'Main Bazaar Road, Fashion Street',
      gstNumber: '',
      currency: '₹',
      defaultTaxPercent: 0,
    },
    categories: [...DEFAULT_CATEGORIES],
    nextInvoiceNumber: 1004,
    items: [
      {
        id: 'itm-1',
        sku: 'EAR-001',
        name: 'Gold Plated Jhumka Earrings',
        category: 'Earrings',
        costPrice: 120,
        sellPrice: 250,
        stock: 24,
        minStock: 8,
        supplier: 'Sri Lakshmi Jewels',
        unit: 'pair',
        updatedAt: daysAgo(2),
      },
      {
        id: 'itm-2',
        sku: 'EAR-002',
        name: 'Pearl Drop Oxidised Studs',
        category: 'Earrings',
        costPrice: 65,
        sellPrice: 150,
        stock: 4,
        minStock: 10,
        supplier: 'Sri Lakshmi Jewels',
        unit: 'pair',
        updatedAt: daysAgo(1),
      },
      {
        id: 'itm-3',
        sku: 'HAI-001',
        name: 'Velvet Pearl Hair Scrunchie Set',
        category: 'Hair Accessories',
        costPrice: 40,
        sellPrice: 99,
        stock: 30,
        minStock: 10,
        supplier: 'Glamour Wholesale',
        unit: 'set',
        updatedAt: daysAgo(3),
      },
      {
        id: 'itm-4',
        sku: 'HAI-002',
        name: 'Crystal Bridal Hair Claw Clip',
        category: 'Hair Accessories',
        costPrice: 55,
        sellPrice: 130,
        stock: 3,
        minStock: 8,
        supplier: 'Glamour Wholesale',
        unit: 'pcs',
        updatedAt: daysAgo(1),
      },
      {
        id: 'itm-5',
        sku: 'SAR-001',
        name: 'Kanjeevaram Soft Silk Saree',
        category: 'Sarees',
        costPrice: 1150,
        sellPrice: 1850,
        stock: 12,
        minStock: 4,
        supplier: 'Kanchi Looms',
        unit: 'pcs',
        updatedAt: daysAgo(4),
      },
      {
        id: 'itm-6',
        sku: 'DRS-001',
        name: 'Floral Georgette Anarkali Dress',
        category: 'Dresses',
        costPrice: 680,
        sellPrice: 1199,
        stock: 9,
        minStock: 4,
        supplier: 'Jaipur Trends',
        unit: 'pcs',
        updatedAt: daysAgo(2),
      },
      {
        id: 'itm-7',
        sku: 'CLO-001',
        name: 'Cotton Chikankari Kurti',
        category: 'Ladies Clothing',
        costPrice: 360,
        sellPrice: 650,
        stock: 15,
        minStock: 5,
        supplier: 'Jaipur Trends',
        unit: 'pcs',
        updatedAt: daysAgo(5),
      },
      {
        id: 'itm-8',
        sku: 'COS-001',
        name: 'Matte Liquid Lipstick (Rosewood)',
        category: 'Cosmetics',
        costPrice: 140,
        sellPrice: 280,
        stock: 2,
        minStock: 8,
        supplier: 'Aura Beauty Distributors',
        unit: 'pcs',
        updatedAt: daysAgo(1),
      },
      {
        id: 'itm-9',
        sku: 'COS-002',
        name: 'Waterproof Kajal & Eyeliner Combo',
        category: 'Cosmetics',
        costPrice: 110,
        sellPrice: 220,
        stock: 18,
        minStock: 6,
        supplier: 'Aura Beauty Distributors',
        unit: 'set',
        updatedAt: daysAgo(3),
      },
      {
        id: 'itm-10',
        sku: 'JEW-001',
        name: 'Kundan Choker Necklace Set',
        category: 'Jewellery',
        costPrice: 480,
        sellPrice: 899,
        stock: 6,
        minStock: 3,
        supplier: 'Sri Lakshmi Jewels',
        unit: 'set',
        updatedAt: daysAgo(2),
      },
      {
        id: 'itm-11',
        sku: 'BAG-001',
        name: 'Quilted Rose Gold Sling Handbag',
        category: 'Handbags',
        costPrice: 350,
        sellPrice: 699,
        stock: 2,
        minStock: 5,
        supplier: 'Metro Bags & Co',
        unit: 'pcs',
        updatedAt: daysAgo(2),
      },
      {
        id: 'itm-12',
        sku: 'BAN-001',
        name: 'Silk Thread Bridal Bangles (Set of 12)',
        category: 'Bangles',
        costPrice: 160,
        sellPrice: 340,
        stock: 14,
        minStock: 6,
        supplier: 'Glamour Wholesale',
        unit: 'set',
        updatedAt: daysAgo(1),
      },
    ],
    sales: [
      {
        id: 'sal-1',
        invoiceNo: 'INV-1001',
        date: daysAgo(2),
        customerName: 'Ananya Sharma',
        customerPhone: '9845012345',
        items: [
          {
            itemId: 'itm-5',
            name: 'Kanjeevaram Soft Silk Saree',
            category: 'Sarees',
            qty: 1,
            price: 1850,
            costPrice: 1150,
            total: 1850,
          },
          {
            itemId: 'itm-1',
            name: 'Gold Plated Jhumka Earrings',
            category: 'Earrings',
            qty: 1,
            price: 250,
            costPrice: 120,
            total: 250,
          },
        ],
        subtotal: 2100,
        discount: 100,
        taxPercent: 0,
        taxAmount: 0,
        grandTotal: 2000,
        profit: 730,
        paymentMode: 'UPI',
        notes: 'Festival shopping',
      },
      {
        id: 'sal-2',
        invoiceNo: 'INV-1002',
        date: daysAgo(1),
        customerName: 'Priya Nair',
        customerPhone: '9845098765',
        items: [
          {
            itemId: 'itm-8',
            name: 'Matte Liquid Lipstick (Rosewood)',
            category: 'Cosmetics',
            qty: 2,
            price: 280,
            costPrice: 140,
            total: 560,
          },
          {
            itemId: 'itm-11',
            name: 'Quilted Rose Gold Sling Handbag',
            category: 'Handbags',
            qty: 1,
            price: 699,
            costPrice: 350,
            total: 699,
          },
        ],
        subtotal: 1259,
        discount: 59,
        taxPercent: 0,
        taxAmount: 0,
        grandTotal: 1200,
        profit: 570,
        paymentMode: 'Cash',
        notes: '',
      },
      {
        id: 'sal-3',
        invoiceNo: 'INV-1003',
        date: daysAgo(0),
        customerName: 'Divya Krishnan',
        customerPhone: '9880123456',
        items: [
          {
            itemId: 'itm-6',
            name: 'Floral Georgette Anarkali Dress',
            category: 'Dresses',
            qty: 1,
            price: 1199,
            costPrice: 680,
            total: 1199,
          },
          {
            itemId: 'itm-12',
            name: 'Silk Thread Bridal Bangles (Set of 12)',
            category: 'Bangles',
            qty: 1,
            price: 340,
            costPrice: 160,
            total: 340,
          },
        ],
        subtotal: 1539,
        discount: 39,
        taxPercent: 0,
        taxAmount: 0,
        grandTotal: 1500,
        profit: 660,
        paymentMode: 'UPI',
        notes: 'Gift wrap requested',
      },
    ],
    stockLogs: [
      {
        id: 'stk-1',
        date: daysAgo(4),
        supplier: 'Sri Lakshmi Jewels',
        invoiceRef: 'SLJ-882',
        items: [
          {
            itemId: 'itm-1',
            name: 'Gold Plated Jhumka Earrings',
            qtyAdded: 15,
            costPrice: 120,
            totalCost: 1800,
          },
          {
            itemId: 'itm-10',
            name: 'Kundan Choker Necklace Set',
            qtyAdded: 4,
            costPrice: 480,
            totalCost: 1920,
          },
        ],
        totalCost: 3720,
        notes: 'New festive collection arrival',
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        date: daysAgo(4),
        category: 'Stock Purchase',
        description: 'Sri Lakshmi Jewels — Invoice SLJ-882',
        amount: 3720,
        paymentMode: 'UPI',
      },
      {
        id: 'exp-2',
        date: daysAgo(3),
        category: 'Packaging',
        description: 'Boutique carry bags, jewellery boxes & tissue',
        amount: 850,
        paymentMode: 'Cash',
      },
      {
        id: 'exp-3',
        date: daysAgo(1),
        category: 'Electricity',
        description: 'Monthly shop electricity bill',
        amount: 1450,
        paymentMode: 'UPI',
      },
    ],
  };
}

export function loadDB() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedData();
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  const raw = fs.readFileSync(DB_PATH, 'utf-8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(raw);
  if (!parsed.khataPayments) parsed.khataPayments = [];
  if (!parsed.supplierPayments) parsed.supplierPayments = [];
  if (!parsed.dailyClosings) parsed.dailyClosings = [];
  return parsed;
}

export function saveDB(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
}
