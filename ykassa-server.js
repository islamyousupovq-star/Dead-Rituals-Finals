import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const app = express();
app.use(express.json());

const root = process.cwd();
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'ykassa', 'config.json'), 'utf8'));
const products = () => JSON.parse(fs.readFileSync(path.join(root, 'ykassa', 'products.json'), 'utf8'));

app.use('/ykassa', express.static(path.join(root, 'ykassa')));
app.use('/', express.static(root));

app.post('/ykassa/api/create-payment', async (req, res) => {
  try {
    const { productId, login } = req.body || {};
    const item = products().find(x => x.id === productId);
    if (!item) return res.status(400).json({ error: 'Unknown productId' });

    const idempotenceKey = crypto.randomUUID();

    const payload = {
      amount: { value: item.price, currency: item.currency || cfg.currency },
      capture: true,
      confirmation: { type: 'redirect', return_url: cfg.returnUrl },
      description: `Покупка: ${item.title}`,
      metadata: { productId: item.id, login: login || null }
    };

    const auth = Buffer.from(`${cfg.shopId}:${cfg.secretKey}`).toString('base64');
    const r = await fetch('https://api.yookassa.ru/v3/payments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotence-Key': idempotenceKey,
        'Authorization': `Basic ${auth}`
      },
      body: JSON.stringify(payload)
    });

    const data = await r.json();
    if (!r.ok) return res.status(502).json({ error: data?.description || 'YooKassa error', details: data });

    return res.json({ confirmation_url: data?.confirmation?.confirmation_url, payment_id: data?.id });
  } catch (e) {
    return res.status(500).json({ error: 'Server error', details: String(e?.message || e) });
  }
});

app.listen(3000, () => console.log('Server: http://localhost:3000'));
