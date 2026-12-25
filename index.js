import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { prisma, DEFAULT_CATEGORIES, ensureStoreSettings } from './db.js';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(
  cors({
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);
app.options('*', cors());
app.use(express.json({ limit: '10mb' }));

const makeId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'neon-postgresql-prisma', time: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ status: 'error', error: err.message });
  }
});

// Full state bootstrap
app.get('/api/bootstrap', async (req, res) => {
  try {
    const [
      setting,
      items,
      sales,
      stockLogs,
      expenses,
      khataPayments,
      supplierPayments,
      dailyClosings,
    ] = await Promise.all([
      ensureStoreSettings(),
      prisma.item.findMany({ orderBy: { updatedAt: 'desc' } }),
      prisma.sale.findMany({ orderBy: { date: 'desc' } }),
      prisma.stockLog.findMany({ orderBy: { date: 'desc' } }),
      prisma.expense.findMany({ orderBy: { date: 'desc' } }),
      prisma.khataPayment.findMany({ orderBy: { date: 'desc' } }),
      prisma.supplierPayment.findMany({ orderBy: { date: 'desc' } }),
      prisma.dailyClosing.findMany({ orderBy: { date: 'desc' } }),
    ]);

    const categories = Array.isArray(setting.categories) && setting.categories.length > 0
      ? setting.categories
      : [...DEFAULT_CATEGORIES];

    res.json({
      storeInfo: {
        name: setting.name,
        tagline: setting.tagline,
        phone: setting.phone,
        address: setting.address,
        gstNumber: setting.gstNumber,
        currency: setting.currency,
        defaultTaxPercent: setting.defaultTaxPercent,
        geminiApiKey: setting.geminiApiKey,
      },
      categories,
      nextInvoiceNumber: setting.nextInvoiceNumber,
      items,
      sales,
      stockLogs,
      expenses,
      khataPayments,
      supplierPayments,
      dailyClosings,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update store settings
app.put('/api/store-info', async (req, res) => {
  try {
    await ensureStoreSettings();
    const { name, tagline, phone, address, gstNumber, currency, defaultTaxPercent, geminiApiKey } =
      req.body;
    const updated = await prisma.storeSetting.update({
      where: { id: 'default' },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(tagline !== undefined ? { tagline } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(address !== undefined ? { address } : {}),
        ...(gstNumber !== undefined ? { gstNumber } : {}),
        ...(currency !== undefined ? { currency } : {}),
        ...(defaultTaxPercent !== undefined ? { defaultTaxPercent: Number(defaultTaxPercent) || 0 } : {}),
        ...(geminiApiKey !== undefined ? { geminiApiKey } : {}),
      },
    });
    res.json({
      name: updated.name,
      tagline: updated.tagline,
      phone: updated.phone,
      address: updated.address,
      gstNumber: updated.gstNumber,
      currency: updated.currency,
      defaultTaxPercent: updated.defaultTaxPercent,
      geminiApiKey: updated.geminiApiKey,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add category
app.post('/api/categories', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Category name required' });
    const setting = await ensureStoreSettings();
    const clean = name.trim();
    const cats = Array.isArray(setting.categories) ? [...setting.categories] : [...DEFAULT_CATEGORIES];
    if (!cats.includes(clean)) {
      cats.push(clean);
      await prisma.storeSetting.update({
        where: { id: 'default' },
        data: { categories: cats },
      });
    }
    res.json(cats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ITEMS / INVENTORY ====================

app.get('/api/items', async (req, res) => {
  try {
    const items = await prisma.item.findMany({ orderBy: { updatedAt: 'desc' } });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/items', async (req, res) => {
  try {
    const { name, sku, category, costPrice, sellPrice, stock, minStock, supplier, unit, expiryDate } =
      req.body;
    if (!name || !category) {
      return res.status(400).json({ error: 'Item name and category are required' });
    }

    const count = await prisma.item.count();
    const catPrefix = category.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'ITM';
    const autoSku =
      sku && sku.trim()
        ? sku.trim().toUpperCase()
        : `${catPrefix}-${String(count + 1).padStart(3, '0')}`;

    const setting = await ensureStoreSettings();
    const cats = Array.isArray(setting.categories) ? [...setting.categories] : [...DEFAULT_CATEGORIES];
    if (!cats.includes(category)) {
      cats.push(category);
      await prisma.storeSetting.update({ where: { id: 'default' }, data: { categories: cats } });
    }

    const newItem = await prisma.item.create({
      data: {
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
        expiryDate: (expiryDate || '').trim(),
      },
    });
    res.status(201).json(newItem);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/items/:id', async (req, res) => {
  try {
    const existing = await prisma.item.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Item not found' });

    const updated = await prisma.item.update({
      where: { id: req.params.id },
      data: {
        name: req.body.name !== undefined ? String(req.body.name).trim() : existing.name,
        sku: req.body.sku !== undefined ? String(req.body.sku).trim() : existing.sku,
        category: req.body.category ?? existing.category,
        costPrice: Number(req.body.costPrice ?? existing.costPrice),
        sellPrice: Number(req.body.sellPrice ?? existing.sellPrice),
        stock: Number(req.body.stock ?? existing.stock),
        minStock: Number(req.body.minStock ?? existing.minStock),
        supplier: req.body.supplier !== undefined ? String(req.body.supplier).trim() : existing.supplier,
        unit: req.body.unit !== undefined ? String(req.body.unit).trim() : existing.unit,
        expiryDate: req.body.expiryDate !== undefined ? String(req.body.expiryDate).trim() : existing.expiryDate,
      },
    });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/items/:id', async (req, res) => {
  try {
    await prisma.item.delete({ where: { id: req.params.id } }).catch(() => null);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== BULK EXCEL / CSV IMPORT ====================
app.post('/api/items/bulk-import', async (req, res) => {
  try {
    const { items: incoming = [], mode = 'merge' } = req.body;
    if (!Array.isArray(incoming) || incoming.length === 0) {
      return res.status(400).json({ error: 'No valid rows found in Excel file' });
    }

    const setting = await ensureStoreSettings();
    const cats = Array.isArray(setting.categories) ? [...setting.categories] : [...DEFAULT_CATEGORIES];
    const existingItems = await prisma.item.findMany();

    let addedCount = 0;
    let updatedCount = 0;
    let totalItemsCount = existingItems.length;

    for (const row of incoming) {
      const name = String(row.name || '').trim();
      const category = String(row.category || 'General').trim() || 'General';
      if (!name) continue;

      if (!cats.includes(category)) cats.push(category);

      const stockQty = Number(row.stock) || 0;
      const costPrice = Number(row.costPrice) || 0;
      const sellPrice = Number(row.sellPrice) || 0;
      const minStock = row.minStock !== undefined && row.minStock !== '' ? Number(row.minStock) : 5;
      const supplier = String(row.supplier || '').trim();
      const unit = String(row.unit || 'pcs').trim() || 'pcs';

      const existing = existingItems.find(
        (i) =>
          i.name.toLowerCase() === name.toLowerCase() &&
          i.category.toLowerCase() === category.toLowerCase()
      );

      if (existing && mode === 'merge') {
        await prisma.item.update({
          where: { id: existing.id },
          data: {
            stock: existing.stock + stockQty,
            ...(costPrice > 0 ? { costPrice } : {}),
            ...(sellPrice > 0 ? { sellPrice } : {}),
            ...(supplier ? { supplier } : {}),
          },
        });
        existing.stock += stockQty;
        updatedCount++;
      } else {
        totalItemsCount++;
        const catPrefix = category.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'ITM';
        const created = await prisma.item.create({
          data: {
            id: makeId('itm'),
            sku: `${catPrefix}-${String(totalItemsCount).padStart(3, '0')}`,
            name,
            category,
            costPrice,
            sellPrice,
            stock: stockQty,
            minStock,
            supplier,
            unit,
          },
        });
        existingItems.push(created);
        addedCount++;
      }
    }

    await prisma.storeSetting.update({ where: { id: 'default' }, data: { categories: cats } });
    const allItems = await prisma.item.findMany({ orderBy: { updatedAt: 'desc' } });

    res.status(201).json({
      addedCount,
      updatedCount,
      items: allItems,
      categories: cats,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== QUICK STOCK-IN ====================
app.post('/api/stock-in', async (req, res) => {
  try {
    const { supplier, invoiceRef, notes, recordAsExpense = true, paymentMode = 'Cash', entries } =
      req.body;
    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'At least one stock entry is required' });
    }

    const setting = await ensureStoreSettings();
    const cats = Array.isArray(setting.categories) ? [...setting.categories] : [...DEFAULT_CATEGORIES];
    let totalItemsCount = await prisma.item.count();

    const logItems = [];
    let totalCost = 0;

    for (const entry of entries) {
      const qtyAdded = Number(entry.qtyAdded) || 0;
      if (qtyAdded <= 0) continue;

      if (entry.itemId) {
        const item = await prisma.item.findUnique({ where: { id: entry.itemId } });
        if (item) {
          const newCost = entry.costPrice !== undefined && entry.costPrice !== '' ? Number(entry.costPrice) : item.costPrice;
          const newSell = entry.sellPrice !== undefined && entry.sellPrice !== '' ? Number(entry.sellPrice) : item.sellPrice;
          await prisma.item.update({
            where: { id: item.id },
            data: {
              stock: item.stock + qtyAdded,
              costPrice: newCost,
              sellPrice: newSell,
              ...(supplier && !item.supplier ? { supplier: supplier.trim() } : {}),
            },
          });
          const lineCost = qtyAdded * newCost;
          totalCost += lineCost;
          logItems.push({
            itemId: item.id,
            name: item.name,
            qtyAdded,
            costPrice: newCost,
            totalCost: lineCost,
          });
        }
      } else if (entry.name && entry.category) {
        totalItemsCount++;
        const catPrefix = entry.category.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'ITM';
        if (!cats.includes(entry.category)) cats.push(entry.category);

        const newItem = await prisma.item.create({
          data: {
            id: makeId('itm'),
            sku: `${catPrefix}-${String(totalItemsCount).padStart(3, '0')}`,
            name: entry.name.trim(),
            category: entry.category,
            costPrice: Number(entry.costPrice) || 0,
            sellPrice: Number(entry.sellPrice) || 0,
            stock: qtyAdded,
            minStock: Number(entry.minStock) || 5,
            supplier: (supplier || '').trim(),
            unit: entry.unit || 'pcs',
          },
        });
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

    await prisma.storeSetting.update({ where: { id: 'default' }, data: { categories: cats } });

    const stockLog = await prisma.stockLog.create({
      data: {
        id: makeId('stk'),
        supplier: (supplier || 'Walk-in / Wholesale').trim(),
        invoiceRef: (invoiceRef || '').trim(),
        items: logItems,
        totalCost,
        notes: (notes || '').trim(),
      },
    });

    if (recordAsExpense && totalCost > 0) {
      await prisma.expense.create({
        data: {
          id: makeId('exp'),
          category: 'Stock Purchase',
          description: `${stockLog.supplier}${stockLog.invoiceRef ? ` — Ref ${stockLog.invoiceRef}` : ''} (${logItems.length} item${logItems.length > 1 ? 's' : ''})`,
          amount: totalCost,
          paymentMode,
        },
      });
    }

    const [items, expenses] = await Promise.all([
      prisma.item.findMany({ orderBy: { updatedAt: 'desc' } }),
      prisma.expense.findMany({ orderBy: { date: 'desc' } }),
    ]);

    res.status(201).json({ stockLog, items, expenses });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== BILLING / SALES ====================

app.post('/api/sales', async (req, res) => {
  try {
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

      const invItem = line.itemId
        ? await prisma.item.findUnique({ where: { id: line.itemId } })
        : null;
      const price = Number(line.price ?? invItem?.sellPrice ?? 0);
      const costPrice = Number(invItem?.costPrice ?? 0);
      const lineTotal = price * qty;

      if (invItem) {
        await prisma.item.update({
          where: { id: invItem.id },
          data: { stock: Math.max(0, invItem.stock - qty) },
        });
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

    const setting = await ensureStoreSettings();
    const invoiceNo = `INV-${setting.nextInvoiceNumber || 1001}`;
    await prisma.storeSetting.update({
      where: { id: 'default' },
      data: { nextInvoiceNumber: (setting.nextInvoiceNumber || 1001) + 1 },
    });

    const sale = await prisma.sale.create({
      data: {
        id: makeId('sal'),
        invoiceNo,
        customerName: customerName.trim() || 'Walk-in Customer',
        customerPhone: customerPhone.trim(),
        items: billedItems,
        returns: [],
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
      },
    });

    const allItems = await prisma.item.findMany({ orderBy: { updatedAt: 'desc' } });
    res.status(201).json({ sale, items: allItems });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/sales/:id', async (req, res) => {
  try {
    const oldSale = await prisma.sale.findUnique({ where: { id: req.params.id } });
    if (!oldSale) return res.status(404).json({ error: 'Bill not found' });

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
      return res.status(400).json({ error: 'Bill must have at least one item' });
    }

    // 1. Restore old quantities
    for (const oldLine of Array.isArray(oldSale.items) ? oldSale.items : []) {
      if (oldLine.itemId) {
        await prisma.item
          .update({
            where: { id: oldLine.itemId },
            data: { stock: { increment: Number(oldLine.qty) || 0 } },
          })
          .catch(() => null);
      }
    }

    // 2. Apply updated quantities
    const billedItems = [];
    let subtotal = 0;
    let totalCost = 0;

    for (const line of items) {
      const qty = Number(line.qty) || 0;
      if (qty <= 0) continue;

      const invItem = line.itemId
        ? await prisma.item.findUnique({ where: { id: line.itemId } })
        : null;
      const price = Number(line.price ?? invItem?.sellPrice ?? 0);
      const costPrice = Number(line.costPrice ?? invItem?.costPrice ?? 0);
      const lineTotal = price * qty;

      if (invItem) {
        await prisma.item.update({
          where: { id: invItem.id },
          data: { stock: Math.max(0, invItem.stock - qty) },
        });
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

    const updatedSale = await prisma.sale.update({
      where: { id: req.params.id },
      data: {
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
      },
    });

    const allItems = await prisma.item.findMany({ orderBy: { updatedAt: 'desc' } });
    res.json({ sale: updatedSale, items: allItems });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== ITEM RETURN / EXCHANGE ====================
app.post('/api/sales/:id/return-exchange', async (req, res) => {
  try {
    const sale = await prisma.sale.findUnique({ where: { id: req.params.id } });
    if (!sale) return res.status(404).json({ error: 'Bill not found' });

    const {
      returnItemId,
      returnItemName,
      returnQty = 1,
      returnPrice = 0,
      exchangeItemId = '',
      exchangeQty = 1,
      paymentMode = 'Cash',
      notes = '',
    } = req.body;

    const qtyBack = Number(returnQty) || 1;
    const refundValue = (Number(returnPrice) || 0) * qtyBack;

    if (returnItemId) {
      await prisma.item
        .update({
          where: { id: returnItemId },
          data: { stock: { increment: qtyBack } },
        })
        .catch(() => null);
    }

    let exchangeValue = 0;
    let exchangeItemName = '';

    if (exchangeItemId) {
      const invEx = await prisma.item.findUnique({ where: { id: exchangeItemId } });
      if (invEx) {
        const qEx = Number(exchangeQty) || 1;
        await prisma.item.update({
          where: { id: invEx.id },
          data: { stock: Math.max(0, invEx.stock - qEx) },
        });
        exchangeValue = (Number(invEx.sellPrice) || 0) * qEx;
        exchangeItemName = `${invEx.name} (×${qEx})`;
      }
    }

    const netDiff = Math.round((exchangeValue - refundValue) * 100) / 100;
    const prevReturns = Array.isArray(sale.returns) ? [...sale.returns] : [];
    const record = {
      id: makeId('ret'),
      date: new Date().toISOString(),
      type: exchangeItemId ? 'Exchange' : 'Return',
      returned: `${returnItemName || 'Item'} (×${qtyBack})`,
      exchangedFor: exchangeItemName || null,
      refundValue,
      exchangeValue,
      netDifference: netDiff,
      paymentMode,
      notes: notes.trim(),
    };
    prevReturns.unshift(record);

    const updatedSale = await prisma.sale.update({
      where: { id: req.params.id },
      data: {
        returns: prevReturns,
        grandTotal: Math.max(0, Math.round((sale.grandTotal + netDiff) * 100) / 100),
        notes: `${sale.notes ? sale.notes + ' | ' : ''}${record.type}: ${record.returned}${
          record.exchangedFor ? ` → ${record.exchangedFor}` : ''
        }`,
      },
    });

    const allItems = await prisma.item.findMany({ orderBy: { updatedAt: 'desc' } });
    res.json({ sale: updatedSale, items: allItems, record });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sales/:id', async (req, res) => {
  try {
    const sale = await prisma.sale.findUnique({ where: { id: req.params.id } });
    if (sale) {
      for (const line of Array.isArray(sale.items) ? sale.items : []) {
        if (line.itemId) {
          await prisma.item
            .update({
              where: { id: line.itemId },
              data: { stock: { increment: Number(line.qty) || 0 } },
            })
            .catch(() => null);
        }
      }
      await prisma.sale.delete({ where: { id: req.params.id } });
    }
    const allItems = await prisma.item.findMany({ orderBy: { updatedAt: 'desc' } });
    res.json({ ok: true, items: allItems });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== EXPENSES ====================
app.post('/api/expenses', async (req, res) => {
  try {
    const { category = 'Other', description = '', amount, paymentMode = 'Cash', date } = req.body;
    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Valid expense amount is required' });
    }
    const expense = await prisma.expense.create({
      data: {
        id: makeId('exp'),
        date: date ? new Date(date) : new Date(),
        category,
        description: description.trim() || category,
        amount: Number(amount),
        paymentMode,
      },
    });
    res.status(201).json(expense);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/expenses/:id', async (req, res) => {
  try {
    await prisma.expense.delete({ where: { id: req.params.id } }).catch(() => null);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== KHATA / CUSTOMER CREDIT ====================
app.post('/api/khata/pay', async (req, res) => {
  try {
    const { customerName, customerPhone = '', amount, paymentMode = 'Cash', notes = '' } = req.body;
    const payAmount = Number(amount) || 0;
    if (!customerName || payAmount <= 0) {
      return res.status(400).json({ error: 'Customer name and valid payment amount required' });
    }

    let remaining = payAmount;
    const keyName = customerName.trim().toLowerCase();

    const pendingSales = await prisma.sale.findMany({
      where: { balanceDue: { gt: 0 } },
      orderBy: { date: 'asc' },
    });

    for (const sale of pendingSales) {
      if (remaining <= 0) break;
      if (sale.customerName.trim().toLowerCase() !== keyName) continue;
      const due = Number(sale.balanceDue) || 0;
      const applied = Math.min(due, remaining);
      await prisma.sale.update({
        where: { id: sale.id },
        data: {
          amountPaid: Math.round(((sale.amountPaid ?? sale.grandTotal - due) + applied) * 100) / 100,
          balanceDue: Math.round((due - applied) * 100) / 100,
        },
      });
      remaining = Math.round((remaining - applied) * 100) / 100;
    }

    const payment = await prisma.khataPayment.create({
      data: {
        id: makeId('kht'),
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        amount: payAmount,
        paymentMode,
        notes: notes.trim(),
      },
    });

    const [sales, khataPayments] = await Promise.all([
      prisma.sale.findMany({ orderBy: { date: 'desc' } }),
      prisma.khataPayment.findMany({ orderBy: { date: 'desc' } }),
    ]);

    res.status(201).json({ payment, sales, khataPayments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SUPPLIER LEDGER ====================
app.post('/api/suppliers/pay', async (req, res) => {
  try {
    const { supplier, amount, paymentMode = 'UPI', notes = '', recordAsExpense = false } = req.body;
    const payAmount = Number(amount) || 0;
    if (!supplier || !supplier.trim() || payAmount <= 0) {
      return res.status(400).json({ error: 'Supplier name and valid amount required' });
    }

    const payment = await prisma.supplierPayment.create({
      data: {
        id: makeId('sup'),
        supplier: supplier.trim(),
        amount: payAmount,
        paymentMode,
        notes: notes.trim(),
      },
    });

    if (recordAsExpense) {
      await prisma.expense.create({
        data: {
          id: makeId('exp'),
          category: 'Stock Purchase',
          description: `Supplier payment to ${payment.supplier}${payment.notes ? ` — ${payment.notes}` : ''}`,
          amount: payAmount,
          paymentMode,
        },
      });
    }

    const [supplierPayments, expenses] = await Promise.all([
      prisma.supplierPayment.findMany({ orderBy: { date: 'desc' } }),
      prisma.expense.findMany({ orderBy: { date: 'desc' } }),
    ]);

    res.status(201).json({ payment, supplierPayments, expenses });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== DAILY CLOSING TALLY ====================
app.post('/api/daily-closings', async (req, res) => {
  try {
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

    const targetDate = date || new Date().toISOString().slice(0, 10);

    const closing = await prisma.dailyClosing.upsert({
      where: { date: targetDate },
      update: {
        savedAt: new Date(),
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
      },
      create: {
        id: makeId('cls'),
        date: targetDate,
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
      },
    });

    const dailyClosings = await prisma.dailyClosing.findMany({ orderBy: { date: 'desc' } });
    res.status(201).json({ closing, dailyClosings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==================== SCAN HANDWRITTEN SALES NOTEBOOK ====================
app.post('/api/scan-sales-book', async (req, res) => {
  try {
    const setting = await ensureStoreSettings();
    const { imageBase64, mimeType = 'image/jpeg', apiKey } = req.body;
    const key = (apiKey || setting.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();

    if (!key) {
      return res.status(400).json({
        error: 'Please paste your free Gemini API Key first (from aistudio.google.com).',
      });
    }
    if (!imageBase64) {
      return res.status(400).json({ error: 'Please upload or take a photo of your sales notebook.' });
    }

    const items = await prisma.item.findMany();
    const catalogText = items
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
              { inlineData: { mimeType, data: imageBase64 } },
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
      return res.status(400).json({ error: errData?.error?.message || `Gemini API error (${response.status})` });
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

// ==================== SEED REALISTIC DEMO DATA (PORTFOLIO MODE) ====================
app.post('/api/seed-demo', async (req, res) => {
  try {
    const now = Date.now();
    const daysAgo = (d, h = 12) => {
      const dt = new Date(now - d * 86400000);
      dt.setHours(h, 15, 0, 0);
      return dt;
    };
    const dateOnly = (d) => daysAgo(d).toISOString().slice(0, 10);
    const futureDate = (d) => new Date(now + d * 86400000).toISOString().slice(0, 10);

    await Promise.all([
      prisma.item.deleteMany(),
      prisma.sale.deleteMany(),
      prisma.stockLog.deleteMany(),
      prisma.expense.deleteMany(),
      prisma.khataPayment.deleteMany(),
      prisma.supplierPayment.deleteMany(),
      prisma.dailyClosing.deleteMany(),
    ]);

    const demoItems = [
      { id: 'itm-1', sku: 'EAR-001', name: 'Gold Plated Jhumka Earrings', category: 'Earrings', costPrice: 120, sellPrice: 250, stock: 24, minStock: 8, supplier: 'Sri Lakshmi Jewels', unit: 'pair', expiryDate: '' },
      { id: 'itm-2', sku: 'EAR-002', name: 'Pearl Drop Oxidised Studs', category: 'Earrings', costPrice: 65, sellPrice: 150, stock: 4, minStock: 10, supplier: 'Sri Lakshmi Jewels', unit: 'pair', expiryDate: '' },
      { id: 'itm-3', sku: 'HAI-001', name: 'Velvet Pearl Hair Scrunchie Set', category: 'Hair Accessories', costPrice: 40, sellPrice: 99, stock: 30, minStock: 10, supplier: 'Glamour Wholesale', unit: 'set', expiryDate: '' },
      { id: 'itm-4', sku: 'HAI-002', name: 'Crystal Bridal Hair Claw Clip', category: 'Hair Accessories', costPrice: 55, sellPrice: 130, stock: 3, minStock: 8, supplier: 'Glamour Wholesale', unit: 'pcs', expiryDate: '' },
      { id: 'itm-5', sku: 'SAR-001', name: 'Kanjeevaram Soft Silk Saree', category: 'Sarees', costPrice: 1150, sellPrice: 1850, stock: 12, minStock: 4, supplier: 'Kanchi Looms', unit: 'pcs', expiryDate: '' },
      { id: 'itm-6', sku: 'DRS-001', name: 'Floral Georgette Anarkali Dress', category: 'Dresses', costPrice: 680, sellPrice: 1199, stock: 9, minStock: 4, supplier: 'Jaipur Trends', unit: 'pcs', expiryDate: '' },
      { id: 'itm-7', sku: 'CLO-001', name: 'Cotton Chikankari Kurti', category: 'Ladies Clothing', costPrice: 360, sellPrice: 650, stock: 15, minStock: 5, supplier: 'Jaipur Trends', unit: 'pcs', expiryDate: '' },
      { id: 'itm-8', sku: 'COS-001', name: 'Matte Liquid Lipstick (Rosewood)', category: 'Cosmetics', costPrice: 140, sellPrice: 280, stock: 2, minStock: 8, supplier: 'Aura Beauty Distributors', unit: 'pcs', expiryDate: futureDate(22) },
      { id: 'itm-9', sku: 'COS-002', name: 'Waterproof Kajal & Eyeliner Combo', category: 'Cosmetics', costPrice: 110, sellPrice: 220, stock: 18, minStock: 6, supplier: 'Aura Beauty Distributors', unit: 'set', expiryDate: futureDate(180) },
      { id: 'itm-10', sku: 'JEW-001', name: 'Kundan Choker Necklace Set', category: 'Jewellery', costPrice: 480, sellPrice: 899, stock: 6, minStock: 3, supplier: 'Sri Lakshmi Jewels', unit: 'set', expiryDate: '' },
      { id: 'itm-11', sku: 'BAG-001', name: 'Quilted Rose Gold Sling Handbag', category: 'Handbags', costPrice: 350, sellPrice: 699, stock: 2, minStock: 5, supplier: 'Metro Bags & Co', unit: 'pcs', expiryDate: '' },
      { id: 'itm-12', sku: 'BAN-001', name: 'Silk Thread Bridal Bangles (Set of 12)', category: 'Bangles', costPrice: 160, sellPrice: 340, stock: 14, minStock: 6, supplier: 'Glamour Wholesale', unit: 'set', expiryDate: '' },
      { id: 'itm-13', sku: 'STA-001', name: 'A4 Ruled Spiral Notebook', category: 'Stationery', costPrice: 35, sellPrice: 65, stock: 42, minStock: 12, supplier: 'City Paper Mart', unit: 'pcs', expiryDate: '' },
      { id: 'itm-14', sku: 'SAN-001', name: 'Cotton Sanitary Pads (XL Pack)', category: 'Sanitary', costPrice: 85, sellPrice: 125, stock: 20, minStock: 8, supplier: 'Care Distributors', unit: 'box', expiryDate: futureDate(35) },
    ];

    const demoSales = [
      {
        id: 'sal-1', invoiceNo: 'INV-1001', date: daysAgo(6, 11), customerName: 'Meera Reddy', customerPhone: '9845011122',
        items: [{ itemId: 'itm-5', name: 'Kanjeevaram Soft Silk Saree', category: 'Sarees', qty: 1, price: 1850, costPrice: 1150, total: 1850 }],
        returns: [], subtotal: 1850, discount: 50, taxPercent: 0, taxAmount: 0, grandTotal: 1800, amountPaid: 1800, balanceDue: 0, profit: 650, paymentMode: 'UPI', notes: 'Wedding gift',
      },
      {
        id: 'sal-2', invoiceNo: 'INV-1002', date: daysAgo(5, 16), customerName: 'Kavya Rao', customerPhone: '9845022233',
        items: [
          { itemId: 'itm-6', name: 'Floral Georgette Anarkali Dress', category: 'Dresses', qty: 1, price: 1199, costPrice: 680, total: 1199 },
          { itemId: 'itm-1', name: 'Gold Plated Jhumka Earrings', category: 'Earrings', qty: 2, price: 250, costPrice: 120, total: 500 },
        ],
        returns: [], subtotal: 1699, discount: 99, taxPercent: 0, taxAmount: 0, grandTotal: 1600, amountPaid: 1600, balanceDue: 0, profit: 680, paymentMode: 'Cash', notes: '',
      },
      {
        id: 'sal-3', invoiceNo: 'INV-1003', date: daysAgo(4, 13), customerName: 'Sneha Patel', customerPhone: '9880199988',
        items: [
          { itemId: 'itm-10', name: 'Kundan Choker Necklace Set', category: 'Jewellery', qty: 1, price: 899, costPrice: 480, total: 899 },
          { itemId: 'itm-12', name: 'Silk Thread Bridal Bangles (Set of 12)', category: 'Bangles', qty: 2, price: 340, costPrice: 160, total: 680 },
        ],
        returns: [], subtotal: 1579, discount: 79, taxPercent: 0, taxAmount: 0, grandTotal: 1500, amountPaid: 900, balanceDue: 600, profit: 700, paymentMode: 'Credit', notes: 'Part payment via Udhaar',
      },
      {
        id: 'sal-4', invoiceNo: 'INV-1004', date: daysAgo(3, 18), customerName: 'Ananya Sharma', customerPhone: '9845012345',
        items: [
          { itemId: 'itm-8', name: 'Matte Liquid Lipstick (Rosewood)', category: 'Cosmetics', qty: 3, price: 280, costPrice: 140, total: 840 },
          { itemId: 'itm-9', name: 'Waterproof Kajal & Eyeliner Combo', category: 'Cosmetics', qty: 2, price: 220, costPrice: 110, total: 440 },
        ],
        returns: [], subtotal: 1280, discount: 80, taxPercent: 0, taxAmount: 0, grandTotal: 1200, amountPaid: 1200, balanceDue: 0, profit: 560, paymentMode: 'UPI', notes: '',
      },
      {
        id: 'sal-5', invoiceNo: 'INV-1005', date: daysAgo(2, 15), customerName: 'Priya Nair', customerPhone: '9845098765',
        items: [
          { itemId: 'itm-5', name: 'Kanjeevaram Soft Silk Saree', category: 'Sarees', qty: 1, price: 1850, costPrice: 1150, total: 1850 },
          { itemId: 'itm-11', name: 'Quilted Rose Gold Sling Handbag', category: 'Handbags', qty: 1, price: 699, costPrice: 350, total: 699 },
        ],
        returns: [], subtotal: 2549, discount: 49, taxPercent: 0, taxAmount: 0, grandTotal: 2500, amountPaid: 2000, balanceDue: 500, profit: 1000, paymentMode: 'Credit', notes: 'Regular customer',
      },
      {
        id: 'sal-6', invoiceNo: 'INV-1006', date: daysAgo(1, 17), customerName: 'Divya Krishnan', customerPhone: '9880123456',
        items: [
          { itemId: 'itm-7', name: 'Cotton Chikankari Kurti', category: 'Ladies Clothing', qty: 2, price: 650, costPrice: 360, total: 1300 },
          { itemId: 'itm-13', name: 'A4 Ruled Spiral Notebook', category: 'Stationery', qty: 4, price: 65, costPrice: 35, total: 260 },
          { itemId: 'itm-14', name: 'Cotton Sanitary Pads (XL Pack)', category: 'Sanitary', qty: 2, price: 125, costPrice: 85, total: 250 },
        ],
        returns: [], subtotal: 1810, discount: 60, taxPercent: 0, taxAmount: 0, grandTotal: 1750, amountPaid: 1750, balanceDue: 0, profit: 720, paymentMode: 'UPI', notes: '',
      },
      {
        id: 'sal-7', invoiceNo: 'INV-1007', date: daysAgo(0, 11), customerName: 'Ananya Sharma', customerPhone: '9845012345',
        items: [
          { itemId: 'itm-1', name: 'Gold Plated Jhumka Earrings', category: 'Earrings', qty: 2, price: 250, costPrice: 120, total: 500 },
          { itemId: 'itm-6', name: 'Floral Georgette Anarkali Dress', category: 'Dresses', qty: 1, price: 1199, costPrice: 680, total: 1199 },
          { itemId: 'itm-3', name: 'Velvet Pearl Hair Scrunchie Set', category: 'Hair Accessories', qty: 3, price: 99, costPrice: 40, total: 297 },
        ],
        returns: [], subtotal: 1996, discount: 96, taxPercent: 0, taxAmount: 0, grandTotal: 1900, amountPaid: 1900, balanceDue: 0, profit: 860, paymentMode: 'Cash', notes: 'Festival shopping',
      },
    ];

    const demoStockLogs = [
      {
        id: 'stk-1', date: daysAgo(5), supplier: 'Sri Lakshmi Jewels', invoiceRef: 'SLJ-882',
        items: [
          { itemId: 'itm-1', name: 'Gold Plated Jhumka Earrings', qtyAdded: 20, costPrice: 120, totalCost: 2400 },
          { itemId: 'itm-10', name: 'Kundan Choker Necklace Set', qtyAdded: 6, costPrice: 480, totalCost: 2880 },
        ],
        totalCost: 5280, notes: 'Festive bridal arrival',
      },
      {
        id: 'stk-2', date: daysAgo(3), supplier: 'Kanchi Looms', invoiceRef: 'KL-409',
        items: [{ itemId: 'itm-5', name: 'Kanjeevaram Soft Silk Saree', qtyAdded: 8, costPrice: 1150, totalCost: 9200 }],
        totalCost: 9200, notes: 'New silk saree stock',
      },
    ];

    const demoExpenses = [
      { id: 'exp-1', date: daysAgo(5), category: 'Stock Purchase', description: 'Sri Lakshmi Jewels — SLJ-882', amount: 5280, paymentMode: 'UPI' },
      { id: 'exp-2', date: daysAgo(3), category: 'Packaging', description: 'Carry bags, jewellery boxes & gift wrap', amount: 950, paymentMode: 'Cash' },
      { id: 'exp-3', date: daysAgo(1), category: 'Electricity', description: 'Monthly boutique electricity bill', amount: 1450, paymentMode: 'UPI' },
    ];

    const demoKhataPayments = [
      { id: 'kht-1', date: daysAgo(1, 14), customerName: 'Sneha Patel', customerPhone: '9880199988', amount: 300, paymentMode: 'UPI', notes: 'Partial repayment' },
    ];

    const demoSupplierPayments = [
      { id: 'sup-1', date: daysAgo(4), supplier: 'Sri Lakshmi Jewels', amount: 4000, paymentMode: 'UPI', notes: 'Advance settlement' },
    ];

    const demoClosings = [
      {
        id: 'cls-1', date: dateOnly(1), savedAt: daysAgo(1, 21),
        cashSales: 0, upiSales: 1750, cardSales: 0, creditGiven: 0,
        khataCashCollected: 0, khataUpiCollected: 300, cashExpenses: 0,
        expectedCashInDrawer: 0, actualCashCounted: 0, difference: 0, notes: 'All UPI settled cleanly',
      },
    ];

    await prisma.item.createMany({ data: demoItems });
    await prisma.sale.createMany({ data: demoSales });
    await prisma.stockLog.createMany({ data: demoStockLogs });
    await prisma.expense.createMany({ data: demoExpenses });
    await prisma.khataPayment.createMany({ data: demoKhataPayments });
    await prisma.supplierPayment.createMany({ data: demoSupplierPayments });
    await prisma.dailyClosing.createMany({ data: demoClosings });

    const setting = await ensureStoreSettings();
    await prisma.storeSetting.update({
      where: { id: 'default' },
      data: { categories: DEFAULT_CATEGORIES, nextInvoiceNumber: 1008 },
    });

    res.json({
      storeInfo: {
        name: setting.name,
        tagline: setting.tagline,
        phone: setting.phone,
        address: setting.address,
        gstNumber: setting.gstNumber,
        currency: setting.currency,
        defaultTaxPercent: setting.defaultTaxPercent,
        geminiApiKey: setting.geminiApiKey,
      },
      categories: DEFAULT_CATEGORIES,
      nextInvoiceNumber: 1008,
      items: await prisma.item.findMany({ orderBy: { updatedAt: 'desc' } }),
      sales: await prisma.sale.findMany({ orderBy: { date: 'desc' } }),
      stockLogs: await prisma.stockLog.findMany({ orderBy: { date: 'desc' } }),
      expenses: await prisma.expense.findMany({ orderBy: { date: 'desc' } }),
      khataPayments: await prisma.khataPayment.findMany({ orderBy: { date: 'desc' } }),
      supplierPayments: await prisma.supplierPayment.findMany({ orderBy: { date: 'desc' } }),
      dailyClosings: await prisma.dailyClosing.findMany({ orderBy: { date: 'desc' } }),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Reset / clear all store data
app.post('/api/reset-data', async (req, res) => {
  try {
    await Promise.all([
      prisma.item.deleteMany(),
      prisma.sale.deleteMany(),
      prisma.stockLog.deleteMany(),
      prisma.expense.deleteMany(),
      prisma.khataPayment.deleteMany(),
      prisma.supplierPayment.deleteMany(),
      prisma.dailyClosing.deleteMany(),
    ]);
    const setting = await prisma.storeSetting.update({
      where: { id: 'default' },
      data: {
        categories: DEFAULT_CATEGORIES,
        nextInvoiceNumber: 1001,
      },
    });
    res.json({
      storeInfo: setting,
      categories: DEFAULT_CATEGORIES,
      nextInvoiceNumber: 1001,
      items: [],
      sales: [],
      stockLogs: [],
      expenses: [],
      khataPayments: [],
      supplierPayments: [],
      dailyClosings: [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Root API info
app.get('/', (req, res) => {
  res.json({
    service: 'RR FASHIONS Backend API (Neon PostgreSQL + Prisma)',
    status: 'running',
  });
});

app.listen(PORT, () => {
  console.log(`RR FASHIONS Backend API (Prisma + Neon) running at http://localhost:${PORT}`);
});
