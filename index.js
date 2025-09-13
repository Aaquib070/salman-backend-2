const express = require('express');
const cors = require('cors');
const app = express();
const PORT = 3001;
const Datastore = require('nedb-promises');
const path = require('path');
const fs = require('fs');
//const PDFDocument = require('pdfkit');
const pdf = require('pdf-creator-node');



app.use(cors());
app.use(express.json());
app.use(express.static('build'));
app.use('/docs', express.static('docs'));

const dbFactory = (fileName) => Datastore.create({
  filename: `data/${fileName}`,
  timestampData: true,
  autoload: true
});

const db = {
  inventory: dbFactory('inv1.db'),
  purchase: dbFactory('pur1.db'),
  purchasemaster: dbFactory('purmaster1.db'),
  sale: dbFactory('sale1.db'),
  salemaster: dbFactory('salemaster1.db'),
  customer: dbFactory('cus1.db'),
  sequence: dbFactory('seq1.db'),
};

// Utility functions (unchanged)
const createSequence = async (name) => {
  const result = await db.sequence.update(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnUpdatedDocs: true },
  );
  return result.seq;
};

const findAndUpdateById = async (rawdb, id, update) => {
  return await rawdb.update({ _id: id }, { $set: update }, {});
};

const findById = (db, id) => {
  return new Promise((resolve, reject) => {
    db.findOne({ _id: id }, (err, document) => {
      if (err) {
        reject(err);
      } else {
        resolve(document);
      }
    });
  });
};

const formatDate = (date) => {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}
const formatDate2 = (date) => {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}
const formatDate3 = (date2) => {
  const date = new Date(date2);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
}

const genPdf = async (data, sale, cus) => {
  const html = fs.readFileSync(path.join(__dirname, './template.html'), 'utf-8');
  const filename = cus.customerName + "_" + formatDate2(sale.createdAt) + '_invoice_SBT-' + sale.puchaseId + '.pdf';
  let array = [];
  data.forEach((d, number) => {
    const prod = {
      idx: number + 1,
      name: d.name,
      description: d.variant,
      quantity: d.availableQty,
      price: d.salePrice,
      total: d.total
    }
    array.push(prod);
  });
  let subtotal = 0;
  array.forEach(i => {
    subtotal += i.total
  });
  const tax = (subtotal * 20) / 100;
  const grandtotal = subtotal - tax;
  const payment = sale.payment;
  payment.forEach(p => {
    p.date = formatDate3(p.date)
  })
  const obj = {
    prodlist: array,
    total: sale.amount,
    paid: sale.amount - sale.dueAmount,
    due: sale.dueAmount,
    invoice: sale.puchaseId,
    date: formatDate2(sale.createdAt),
    name: cus.customerName,
    area: cus.customerAddress,
    payments: payment
  }
  const document = {
    html: html,
    data: {
      products: obj
    },
    path: './docs/' + filename
  }
  const options = {
    formate: 'A3',
    orientation: 'portrait',
    border: '2mm',
    header: {
      height: '15mm',
      contents: '<h4 style=" color: red;font-size:20;font-weight:800;text-align:center;">CUSTOMER INVOICE</h4>'
    },
    footer: {
      height: '20mm',
      contents: {
        first: 'Cover page',
        2: 'Second page',
        default: '<span style="color: #444;">{{page}}</span>/<span>{{pages}}</span>',
        last: 'Last Page'
      }
    }
  };
  await pdf.create(document, options);
  const filepath = '/docs/' + filename;
  return filepath;
}

// API Endpoints
app.get('/api/inventory', async (req, res) => {
  const result = await db.inventory.find().sort({ createdAt: -1 });
  res.json(result);
});

app.post('/api/inventory', async (req, res) => {
  try {
    const result = await db.inventory.insert(req.body);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.put('/api/inventory/:id', async (req, res) => {
  try {
    await findAndUpdateById(db.inventory, req.params.id, req.body);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/purchasemaster', async (req, res) => {
  const result = await db.purchasemaster.find().sort({ createdAt: -1 });
  res.json(result);
});

app.post('/api/purchase', async (req, res) => {
  try {
    const data = req.body;
    const puchaseId = await createSequence('purchaseSeq');
    for (let i = 0; i < data.puchases.length; i = i + 1) {
      const puchase = data.puchases[i];
      puchase.id = puchaseId;
      puchase.productId = puchase._id;
      delete puchase._id;
      const inv = await db.inventory.find({ _id: puchase.productId });
      if (inv.length > 0) {
        const update = {
          availableQty: inv[0].availableQty + puchase.availableQty,
          salePrice: puchase.salePrice
        }
        if (inv[0].costPrice !== puchase.costPrice) {
          const newCostPrice = ((inv[0].costPrice * inv[0].availableQty) + (puchase.costPrice * puchase.availableQty)) / (inv[0].availableQty + puchase.availableQty)
          update.costPrice = newCostPrice;
        }
        await findAndUpdateById(db.inventory, inv[0]._id, update);
      }
      db.purchase.insert(puchase);
    }
    db.purchasemaster.insert({ puchaseId, amount: data.amount, qty: data.qty });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/customer', async (req, res) => {
  try {
    const result = await db.customer.find().sort({ createdAt: -1 });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/customer/:id', async (req, res) => {
  try {
    const result = await db.customer.find({ _id: req.params.id });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/customer/search/:name', async (req, res) => {
  try {
    const regex = new RegExp(req.params.name, 'i');
    const result = await db.customer.find({ customerName: regex });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.post('/api/sale', async (req, res) => {
  try {
    const data = req.body;
    const puchaseId = await createSequence('saleSeq');
    const checkduplicate = await db.salemaster.find({ puchaseId: puchaseId });
    if (checkduplicate.length > 0) {
      res.json({ success: true });
      return;
    }
    for (let i = 0; i < data.puchases.length; i = i + 1) {
      const puchase = data.puchases[i];
      puchase.id = puchaseId;
      puchase.productId = puchase._id;
      delete puchase._id;
      const inv = await db.inventory.find({ _id: puchase.productId });
      if (inv.length > 0) {
        const update = {
          availableQty: inv[0].availableQty - puchase.availableQty,
        }
        await findAndUpdateById(db.inventory, inv[0]._id, update);
      }
      db.sale.insert(puchase);
    }
    if (data.customer._id) {
      const cust = await db.customer.findOne({ _id: data.customer._id });
      findAndUpdateById(db.customer, cust._id, { amount: cust.amount + data.amount, dueAmount: cust.dueAmount + data.amount })
    } else {
      const customer = data.customer
      customer.amount = data.amount;
      customer.dueAmount = data.amount;
      const cust = await db.customer.insert(customer)
      data.customer._id = cust._id
    }
    db.salemaster.insert({ puchaseId, amount: data.amount, qty: data.qty, payment: [], dueAmount: data.amount, customer: data.customer, status: 'DUE' });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/salemaster', async (req, res) => {
  const result = await db.salemaster.find().sort({ createdAt: -1 });
  res.json(result);
});

app.get('/api/salemaster/customer/:id', async (req, res) => {
  const result = await db.salemaster.find({ "customer._id": req.params.id }).sort({ createdAt: -1 });
  res.json(result);
});

app.post('/api/salemaster/payment', async (req, res) => {
  const data = req.body;
  const result = await db.salemaster.find({ puchaseId: data.payId });
  if (result.length > 0) {
    const payment = result[0].payment;
    payment.push({ amount: data.payAmount, date: data.payDate });
    const dueAmount = result[0].dueAmount - data.payAmount;
    let status = "PARTIALLY-PAID"
    if (dueAmount <= 0) {
      status = "PAID"
    }
    findAndUpdateById(db.salemaster, result[0]._id, { payment, dueAmount, status })
    const customer = await db.customer.findOne({ _id: result[0].customer._id });
    const custDueAmount = customer.dueAmount - data.payAmount;
    findAndUpdateById(db.customer, customer._id, { dueAmount: custDueAmount })
  }
  res.json({ success: true });
});

app.get('/api/purchase/:id', async (req, res) => {
  try {
    const result = await db.purchase.find({ id: req.params.id });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/sale/:id', async (req, res) => {
  try {
    const result = await db.sale.find({ id: req.params.id }).sort({ name: 1 });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/sale/pdf/:id', async (req, res) => {
  try {
    const result = await db.sale.find({ id: req.params.id }).sort({ name: 1 });
    const sale = await db.salemaster.findOne({ puchaseId: req.params.id });
    const cus = await db.customer.findOne({ _id: sale.customer._id });
    const respath = await genPdf(result, sale, cus);
    res.json({ pdf: respath });
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/inventory/search/:name', async (req, res) => {
  try {
    const regex = new RegExp(req.params.name, 'i');
    const result = await db.inventory.find({ name: regex });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

app.get('/api/analytics', async (req, res) => {
  try {
    const inv = await db.inventory.find({});
    const invValue = inv.map(i => i.costPrice * i.availableQty).reduce((acc, total) => acc + total, 0);
    const pur = await db.purchasemaster.find({});
    const purValue = pur.map(i => i.amount).reduce((acc, total) => acc + total, 0);
    const sale = await db.salemaster.find({});
    const saleValue = sale.map(i => i.amount).reduce((acc, total) => acc + total, 0);
    const dueValue = sale.map(i => i.dueAmount).reduce((acc, total) => acc + total, 0);
    const sales = await db.sale.find({}).sort({ name: 1 });
    const profitValue = sales.map(i => {
      const p = i.total - (i.costPrice * i.availableQty)
      return Number(p ? p : 0);
    }).reduce((acc, total) => acc + total, 0);
    const result = {
      invValue, purValue, saleValue, dueValue, profitValue, products: inv.length
    }
    res.json(result);
  } catch (error) {
    res.status(500).json({ error });
  }
});

// Start the server
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});