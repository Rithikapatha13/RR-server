import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadDB, saveDB, DEFAULT_CATEGORIES } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json({ limit: '5mb' }));

const makeId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Full state bootstrap
app.get('/api/bootstrap', (req, res) => {
  const db = loadDB();
  res.json(db);
});

// Update store settings
app.put('/api/store-info', (req, res) => {
  const db = loadDB();
  db.storeInfo = { ...db.storeInfo, ...req.body };
  saveDB(db);
  res.json(db.storeInfo);
});

// Add category
app.post('/api/categories', (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Category name required' });
  const db = loadDB();
  const clean = name.trim();
  if (!db.categories.includes(clean)) {
    db.categories.push(clean);
    saveDB(db);
  }
  res.json(db.categories);
});

// ==================== ITEMS / INVENTORY ====================

app.get('/api/items', (req, res) => {
  const db = loadDB();
  res.json(db.items);
});

app.post('/api/items', (req, res) => {
  const db = loadDB();
  const {
    name,
    sku,
    category,
    costPrice,
    sellPrice,
    stock,
    minStock,
    supplier,
    unit,
  } = req.body;

  if (!name || !category) {
    return res.status(400).json({ error: 'Item name and category are required' });
  }

  const catPrefix = category.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'ITM';
  const autoSku =
    sku && sku.trim()
      ? sku.trim().toUpperCase()
      : `${catPrefix}-${String(db.items.length + 1).padStart(3, '0')}`;

  const newItem = {
    id: makeId('itm'),
    sku: autoSku,
    name: name.trim(),
    category,
    costPrice: Number(costPrice) || 0,
    sellPrice: Number(sellPrice) || 0,
    stock: Number(stock) || 0,
    minStock: Number(minStock) || 5,
    supplier: (supplier || '').trim(),
    unit: (unit || 'pcs').trim(),
    updatedAt: new Date().toISOString(),
  };

  if (!db.categories.includes(category)) {
    db.categories.push(category);
  }

  db.items.unshift(newItem);
  saveDB(db);
  res.status(201).json(newItem);
});

app.put('/api/items/:id', (req, res) => {
  const db = loadDB();
  const idx = db.items.findIndex((i) => i.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Item not found' });

  db.items[idx] = {
    ...db.items[idx],
    ...req.body,
    costPrice: Number(req.body.costPrice ?? db.items[idx].costPrice),
    sellPrice: Number(req.body.sellPrice ?? db.items[idx].sellPrice),
    stock: Number(req.body.stock ?? db.items[idx].stock),
    minStock: Number(req.body.minStock ?? db.items[idx].minStock),
    updatedAt: new Date().toISOString(),
  };
  saveDB(db);
  res.json(db.items[idx]);
});

app.delete('/api/items/:id', (req, res) => {
  const db = loadDB();
  db.items = db.items.filter((i) => i.id !== req.params.id);
  saveDB(db);
  res.json({ ok: true });
});

// ==================== BULK EXCEL / CSV IMPORT (NO BARCODE NEEDED) ====================
app.post('/api/items/bulk-import', (req, res) => {
  const db = loadDB();
  const { items: incoming = [], mode = 'merge' } = req.body;

  if (!Array.isArray(incoming) || incoming.length === 0) {
    return res.status(400).json({ error: 'No valid rows found in Excel file' });
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const row of incoming) {
    const name = String(row.name || '').trim();
    const category = String(row.category || 'General').trim() || 'General';
    if (!name) continue;

    if (!db.categories.includes(category)) {
      db.categories.push(category);
    }

    const stockQty = Number(row.stock) || 0;
    const costPrice = Number(row.costPrice) || 0;
    const sellPrice = Number(row.sellPrice) || 0;
    const minStock = row.minStock !== undefined && row.minStock !== '' ? Number(row.minStock) : 5;
    const supplier = String(row.supplier || '').trim();
    const unit = String(row.unit || 'pcs').trim() || 'pcs';

    const existing = db.items.find(
      (i) =>
        i.name.toLowerCase() === name.toLowerCase() &&
        i.category.toLowerCase() === category.toLowerCase()
    );

    if (existing && mode === 'merge') {
      existing.stock += stockQty;
      if (costPrice > 0) existing.costPrice = costPrice;
      if (sellPrice > 0) existing.sellPrice = sellPrice;
      if (supplier) existing.supplier = supplier;
      existing.updatedAt = new Date().toISOString();
      updatedCount++;
    } else {
      const catPrefix = category.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'ITM';
      db.items.unshift({
        id: makeId('itm'),
        sku: `${catPrefix}-${String(db.items.length + 1).padStart(3, '0')}`,
        name,
        category,
        costPrice,
        sellPrice,
        stock: stockQty,
        minStock,
        supplier,
        unit,
        updatedAt: new Date().toISOString(),
      });
      addedCount++;
    }
  }

  saveDB(db);
  res.status(201).json({
    addedCount,
    updatedCount,
    items: db.items,
    categories: db.categories,
  });
});

// ==================== QUICK STOCK-IN (BULK RESTOCK) ====================
// Makes it super easy to add newly bought stock (both existing items and brand-new items)
app.post('/api/stock-in', (req, res) => {
  const db = loadDB();
  const { supplier, invoiceRef, notes, recordAsExpense = true, paymentMode = 'Cash', entries } = req.body;

  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'At least one stock entry is required' });
  }

  const logItems = [];
  let totalCost = 0;

  for (const entry of entries) {
    const qtyAdded = Number(entry.qtyAdded) || 0;
    if (qtyAdded <= 0) continue;

    if (entry.itemId) {
      const item = db.items.find((i) => i.id === entry.itemId);
      if (item) {
        item.stock += qtyAdded;
        if (entry.costPrice !== undefined && entry.costPrice !== '') {
          item.costPrice = Number(entry.costPrice);
        }
        if (entry.sellPrice !== undefined && entry.sellPrice !== '') {
          item.sellPrice = Number(entry.sellPrice);
        }
        if (supplier && !item.supplier) {
          item.supplier = supplier.trim();
        }
        item.updatedAt = new Date().toISOString();

        const lineCost = qtyAdded * (Number(entry.costPrice) || item.costPrice);
        totalCost += lineCost;
        logItems.push({
          itemId: item.id,
          name: item.name,
          qtyAdded,
          costPrice: Number(entry.costPrice) || item.costPrice,
          totalCost: lineCost,
        });
      }
    } else if (entry.name && entry.category) {
      const catPrefix = entry.category.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'ITM';
      const newItem = {
        id: makeId('itm'),
        sku: `${catPrefix}-${String(db.items.length + 1).padStart(3, '0')}`,
        name: entry.name.trim(),
        category: entry.category,
        costPrice: Number(entry.costPrice) || 0,
        sellPrice: Number(entry.sellPrice) || 0,
        stock: qtyAdded,
        minStock: Number(entry.minStock) || 5,
        supplier: (supplier || '').trim(),
        unit: entry.unit || 'pcs',
        updatedAt: new Date().toISOString(),
      };
      if (!db.categories.includes(entry.category)) {
        db.categories.push(entry.category);
      }
      db.items.unshift(newItem);

      const lineCost = qtyAdded * newItem.costPrice;
      totalCost += lineCost;
      logItems.push({
        itemId: newItem.id,
        name: newItem.name,
        qtyAdded,
        costPrice: newItem.costPrice,
        totalCost: lineCost,
      });
    }
  }

  if (logItems.length === 0) {
    return res.status(400).json({ error: 'No valid stock quantities provided' });
  }

  const stockLog = {
    id: makeId('stk'),
    date: new Date().toISOString(),
    supplier: (supplier || 'Walk-in / Wholesale').trim(),
    invoiceRef: (invoiceRef || '').trim(),
    items: logItems,
    totalCost,
    notes: (notes || '').trim(),
  };

  db.stockLogs.unshift(stockLog);

  if (recordAsExpense && totalCost > 0) {
    db.expenses.unshift({
      id: makeId('exp'),
      date: stockLog.date,
      category: 'Stock Purchase',
      description: `${stockLog.supplier}${stockLog.invoiceRef ? ` — Ref ${stockLog.invoiceRef}` : ''} (${logItems.length} item${logItems.length > 1 ? 's' : ''})`,
      amount: totalCost,
      paymentMode,
    });
  }

  saveDB(db);
  res.status(201).json({ stockLog, items: db.items, expenses: db.expenses });
});

// ==================== BILLING / SALES ====================

app.post('/api/sales', (req, res) => {
  const db = loadDB();
  const {
    customerName = 'Walk-in Customer',
    customerPhone = '',
    items = [],
    discount = 0,
    taxPercent = 0,
    paymentMode = 'Cash',
    amountPaid,
    notes = '',
  } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Bill must contain at least one item' });
  }

  const billedItems = [];
  let subtotal = 0;
  let totalCost = 0;

  for (const line of items) {
    const qty = Number(line.qty) || 0;
    if (qty <= 0) continue;

    const invItem = db.items.find((i) => i.id === line.itemId);
    const price = Number(line.price ?? invItem?.sellPrice ?? 0);
    const costPrice = Number(invItem?.costPrice ?? 0);
    const lineTotal = price * qty;

    if (invItem) {
      invItem.stock = Math.max(0, invItem.stock - qty);
      invItem.updatedAt = new Date().toISOString();
    }

    subtotal += lineTotal;
    totalCost += costPrice * qty;

    billedItems.push({
      itemId: line.itemId || null,
      name: line.name || invItem?.name || 'Custom Item',
      category: line.category || invItem?.category || 'General',
      qty,
      price,
      costPrice,
      total: lineTotal,
    });
  }

  const cleanDiscount = Math.min(subtotal, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, subtotal - cleanDiscount);
  const cleanTaxPercent = Math.max(0, Number(taxPercent) || 0);
  const taxAmount = Math.round(((taxable * cleanTaxPercent) / 100) * 100) / 100;
  const grandTotal = Math.round((taxable + taxAmount) * 100) / 100;
  const profit = Math.round((taxable - totalCost) * 100) / 100;

  const paidNow =
    amountPaid !== undefined && amountPaid !== ''
      ? Math.min(grandTotal, Math.max(0, Number(amountPaid) || 0))
      : paymentMode === 'Credit'
      ? 0
      : grandTotal;
  const balanceDue = Math.round(Math.max(0, grandTotal - paidNow) * 100) / 100;

  const invoiceNo = `INV-${db.nextInvoiceNumber || 1001}`;
  db.nextInvoiceNumber = (db.nextInvoiceNumber || 1001) + 1;

  const sale = {
    id: makeId('sal'),
    invoiceNo,
    date: new Date().toISOString(),
    customerName: customerName.trim() || 'Walk-in Customer',
    customerPhone: customerPhone.trim(),
    items: billedItems,
    subtotal,
    discount: cleanDiscount,
    taxPercent: cleanTaxPercent,
    taxAmount,
    grandTotal,
    amountPaid: paidNow,
    balanceDue,
    profit,
    paymentMode,
    notes: notes.trim(),
  };

  db.sales.unshift(sale);
  saveDB(db);
  res.status(201).json({ sale, items: db.items });
});

app.put('/api/sales/:id', (req, res) => {
  const db = loadDB();
  const idx = db.sales.findIndex((s) => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Bill not found' });

  const oldSale = db.sales[idx];
  const {
    customerName = oldSale.customerName,
    customerPhone = oldSale.customerPhone,
    items = [],
    discount = 0,
    taxPercent = 0,
    paymentMode = oldSale.paymentMode,
    notes = '',
  } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Bill must have at least one item (or delete the bill instead)' });
  }

  // 1. Restore old bill quantities back to inventory
  for (const oldLine of oldSale.items) {
    if (oldLine.itemId) {
      const invItem = db.items.find((i) => i.id === oldLine.itemId);
      if (invItem) {
        invItem.stock += Number(oldLine.qty) || 0;
      }
    }
  }

  // 2. Apply updated bill quantities & recalculate totals
  const billedItems = [];
  let subtotal = 0;
  let totalCost = 0;

  for (const line of items) {
    const qty = Number(line.qty) || 0;
    if (qty <= 0) continue;

    const invItem = db.items.find((i) => i.id === line.itemId);
    const price = Number(line.price ?? invItem?.sellPrice ?? 0);
    const costPrice = Number(line.costPrice ?? invItem?.costPrice ?? 0);
    const lineTotal = price * qty;

    if (invItem) {
      invItem.stock = Math.max(0, invItem.stock - qty);
      invItem.updatedAt = new Date().toISOString();
    }

    subtotal += lineTotal;
    totalCost += costPrice * qty;

    billedItems.push({
      itemId: line.itemId || null,
      name: line.name || invItem?.name || 'Custom Item',
      category: line.category || invItem?.category || 'General',
      qty,
      price,
      costPrice,
      total: lineTotal,
    });
  }

  const cleanDiscount = Math.min(subtotal, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, subtotal - cleanDiscount);
  const cleanTaxPercent = Math.max(0, Number(taxPercent) || 0);
  const taxAmount = Math.round(((taxable * cleanTaxPercent) / 100) * 100) / 100;
  const grandTotal = Math.round((taxable + taxAmount) * 100) / 100;
  const profit = Math.round((taxable - totalCost) * 100) / 100;

  const updatedSale = {
    ...oldSale,
    customerName: customerName.trim() || 'Walk-in Customer',
    customerPhone: customerPhone.trim(),
    items: billedItems,
    subtotal,
    discount: cleanDiscount,
    taxPercent: cleanTaxPercent,
    taxAmount,
    grandTotal,
    profit,
    paymentMode,
    notes: notes.trim(),
  };

  db.sales[idx] = updatedSale;
  saveDB(db);
  res.json({ sale: updatedSale, items: db.items });
});

app.delete('/api/sales/:id', (req, res) => {
  const db = loadDB();
  const sale = db.sales.find((s) => s.id === req.params.id);
  if (sale) {
    // Restore stock for all items in the cancelled bill
    for (const line of sale.items) {
      if (line.itemId) {
        const invItem = db.items.find((i) => i.id === line.itemId);
        if (invItem) {
          invItem.stock += Number(line.qty) || 0;
          invItem.updatedAt = new Date().toISOString();
        }
      }
    }
  }
  db.sales = db.sales.filter((s) => s.id !== req.params.id);
  saveDB(db);
  res.json({ ok: true, items: db.items });
});

// ==================== EXPENSES / ACCOUNTS ====================

app.post('/api/expenses', (req, res) => {
  const db = loadDB();
  const { category = 'Other', description = '', amount, paymentMode = 'Cash', date } = req.body;
  if (!amount || Number(amount) <= 0) {
    return res.status(400).json({ error: 'Valid expense amount is required' });
  }
  const expense = {
    id: makeId('exp'),
    date: date || new Date().toISOString(),
    category,
    description: description.trim() || category,
    amount: Number(amount),
    paymentMode,
  };
  db.expenses.unshift(expense);
  saveDB(db);
  res.status(201).json(expense);
});

app.delete('/api/expenses/:id', (req, res) => {
  const db = loadDB();
  db.expenses = db.expenses.filter((e) => e.id !== req.params.id);
  saveDB(db);
  res.json({ ok: true });
});

// ==================== KHATA / CUSTOMER CREDIT ====================
app.post('/api/khata/pay', (req, res) => {
  const db = loadDB();
  const { customerName, customerPhone = '', amount, paymentMode = 'Cash', notes = '' } = req.body;
  const payAmount = Number(amount) || 0;
  if (!customerName || payAmount <= 0) {
    return res.status(400).json({ error: 'Customer name and valid payment amount required' });
  }

  let remaining = payAmount;
  const keyName = customerName.trim().toLowerCase();

  // Apply repayment to oldest pending bills for this customer
  const matchingSales = db.sales
    .filter(
      (s) =>
        (s.balanceDue || 0) > 0 &&
        s.customerName.trim().toLowerCase() === keyName
    )
    .reverse();

  for (const sale of matchingSales) {
    if (remaining <= 0) break;
    const due = Number(sale.balanceDue) || 0;
    const applied = Math.min(due, remaining);
    sale.amountPaid = Math.round(((sale.amountPaid ?? sale.grandTotal - due) + applied) * 100) / 100;
    sale.balanceDue = Math.round((due - applied) * 100) / 100;
    remaining = Math.round((remaining - applied) * 100) / 100;
  }

  const payment = {
    id: makeId('kht'),
    date: new Date().toISOString(),
    customerName: customerName.trim(),
    customerPhone: customerPhone.trim(),
    amount: payAmount,
    paymentMode,
    notes: notes.trim(),
  };

  db.khataPayments.unshift(payment);
  saveDB(db);
  res.status(201).json({ payment, sales: db.sales, khataPayments: db.khataPayments });
});

// ==================== SUPPLIER / WHOLESALER LEDGER ====================
app.post('/api/suppliers/pay', (req, res) => {
  const db = loadDB();
  const {
    supplier,
    amount,
    paymentMode = 'UPI',
    notes = '',
    recordAsExpense = false,
  } = req.body;

  const payAmount = Number(amount) || 0;
  if (!supplier || !supplier.trim() || payAmount <= 0) {
    return res.status(400).json({ error: 'Supplier name and valid amount required' });
  }

  const payment = {
    id: makeId('sup'),
    date: new Date().toISOString(),
    supplier: supplier.trim(),
    amount: payAmount,
    paymentMode,
    notes: notes.trim(),
  };

  db.supplierPayments.unshift(payment);

  if (recordAsExpense) {
    db.expenses.unshift({
      id: makeId('exp'),
      date: payment.date,
      category: 'Stock Purchase',
      description: `Supplier payment to ${payment.supplier}${payment.notes ? ` — ${payment.notes}` : ''}`,
      amount: payAmount,
      paymentMode,
    });
  }

  saveDB(db);
  res.status(201).json({
    payment,
    supplierPayments: db.supplierPayments,
    expenses: db.expenses,
  });
});

// ==================== DAILY CLOSING CASH & UPI TALLY ====================
app.post('/api/daily-closings', (req, res) => {
  const db = loadDB();
  const {
    date,
    cashSales = 0,
    upiSales = 0,
    cardSales = 0,
    creditGiven = 0,
    khataCashCollected = 0,
    khataUpiCollected = 0,
    cashExpenses = 0,
    expectedCashInDrawer = 0,
    actualCashCounted = 0,
    difference = 0,
    notes = '',
  } = req.body;

  const closing = {
    id: makeId('cls'),
    date: date || new Date().toISOString().slice(0, 10),
    savedAt: new Date().toISOString(),
    cashSales: Number(cashSales) || 0,
    upiSales: Number(upiSales) || 0,
    cardSales: Number(cardSales) || 0,
    creditGiven: Number(creditGiven) || 0,
    khataCashCollected: Number(khataCashCollected) || 0,
    khataUpiCollected: Number(khataUpiCollected) || 0,
    cashExpenses: Number(cashExpenses) || 0,
    expectedCashInDrawer: Number(expectedCashInDrawer) || 0,
    actualCashCounted: Number(actualCashCounted) || 0,
    difference: Number(difference) || 0,
    notes: notes.trim(),
  };

  // Replace if closing for same date already exists, else prepend
  const existingIdx = db.dailyClosings.findIndex((c) => c.date === closing.date);
  if (existingIdx >= 0) {
    db.dailyClosings[existingIdx] = closing;
  } else {
    db.dailyClosings.unshift(closing);
  }

  saveDB(db);
  res.status(201).json({ closing, dailyClosings: db.dailyClosings });
});

// ==================== SCAN HANDWRITTEN SALES NOTEBOOK (GEMINI VISION) ====================
app.post('/api/scan-sales-book', async (req, res) => {
  try {
    const db = loadDB();
    const { imageBase64, mimeType = 'image/jpeg', apiKey } = req.body;
    const key = (apiKey || db.storeInfo?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();

    if (!key) {
      return res.status(400).json({
        error: 'Please paste your free Gemini API Key first (from aistudio.google.com).',
      });
    }
    if (!imageBase64) {
      return res.status(400).json({ error: 'Please upload or take a photo of your sales notebook.' });
    }

    const catalogText = db.items
      .map((i) => `ID:${i.id} | Name:${i.name} | Category:${i.category} | Price:${i.sellPrice}`)
      .join('\n');

    const prompt = `You are an assistant for a ladies fancy & stationery store called RR FASHIONS.
Read the handwritten sales entries in this notebook photo and match each sold item to the closest item in our store catalog below.

STORE CATALOG:
${catalogText || '(Catalog is empty)'}

Return ONLY a valid JSON array (no markdown, no explanation) where each element has:
{
  "itemId": "matched catalog ID or null if not in catalog",
  "name": "matched catalog item name (or handwritten item name if not in catalog)",
  "handwrittenText": "what was written in the notebook",
  "qty": number (default 1 if not specified),
  "price": number (unit selling price from catalog or notebook)
}`;

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
      key
    )}`;

    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: imageBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const msg = errData?.error?.message || `Gemini API error (${response.status})`;
      return res.status(400).json({ error: msg });
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const cleaned = rawText.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(cleaned);

    res.json({ entries: Array.isArray(parsed) ? parsed : [] });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to read notebook photo' });
  }
});

// Reset / clear sample data
app.post('/api/reset-data', (req, res) => {
  const db = loadDB();
  db.items = [];
  db.sales = [];
  db.stockLogs = [];
  db.expenses = [];
  db.khataPayments = [];
  db.supplierPayments = [];
  db.dailyClosings = [];
  db.categories = [...DEFAULT_CATEGORIES];
  db.nextInvoiceNumber = 1001;
  saveDB(db);
  res.json(db);
});

// Root API info
app.get('/', (req, res) => {
  res.json({
    service: 'Rithia Fancy Store Backend API',
    status: 'running',
    frontendUrl: 'http://localhost:5173',
  });
});

app.listen(PORT, () => {
  console.log(`Backend API running at http://localhost:${PORT}`);
});
