const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(cors());
app.use(express.json());

const USER_FILE = path.join(__dirname, 'users.json');

// 🔒 SECURE MASTER CONFIGURATION: Stored strictly on backend filesystem
const SYSTEM_MASTER_PASSWORD = "MY_SECRET_SUPER_PASSWORD_123";

// ==========================================
// FORCE INITIALIZE DATABASE ON STARTUP
// ==========================================
if (!fs.existsSync(USER_FILE)) {
  console.log("⚠️ users.json not found! Generating fresh database file...");
  fs.writeFileSync(USER_FILE, JSON.stringify([], null, 2));
  console.log("✅ users.json created successfully in: " + USER_FILE);
} else {
  console.log("✅ users.json database found and loaded.");
}

// Safely read from json file database
function readUsersFromFile() {
  try {
    if (!fs.existsSync(USER_FILE)) {
      fs.writeFileSync(USER_FILE, JSON.stringify([], null, 2));
      return [];
    }
    return JSON.parse(fs.readFileSync(USER_FILE, 'utf8'));
  } catch (error) {
    console.error("Database file read error:", error);
    return [];
  }
}

// Safely write to json file database
function writeUsersToFile(usersData) {
  try {
    fs.writeFileSync(USER_FILE, JSON.stringify(usersData, null, 2));
  } catch (error) {
    console.error("Database file write error:", error);
  }
}

// Serve receipts and initialize storage upload path
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
if (!fs.existsSync('./uploads')) fs.mkdirSync('./uploads');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, './uploads/'),
  filename: (req, file, cb) => cb(null, `RECEIPT-${Date.now()}${path.extname(file.originalname)}`)
});
const upload = multer({ storage });

const COMMISSION_RATES = { "Bronze": 0.10, "Silver": 0.15, "Gold": 0.20, "Platinum": 0.30, "Free Tier": 0.00 };

function getTierByBalance(balance) {
  if (balance >= 5000) return "Platinum";
  if (balance >= 1000) return "Gold";
  if (balance >= 500) return "Silver";
  if (balance >= 100) return "Bronze";
  return "Free Tier";
}

// ==========================================
// REGISTRATION PIPELINE
// ==========================================
app.post('/api/register', (req, res) => {
  const { username, email, password, age, incomingRefLink, policyAgreed } = req.body;

  if (!username || !email || !password || !age) {
    return res.status(400).json({ error: "All account configuration parameters are required." });
  }
  if (!policyAgreed) {
    return res.status(400).json({ error: "You must accept terms and conditions policy to deploy a profile node." });
  }

  const userAge = parseInt(age);
  if (isNaN(userAge) || userAge < 18) {
    return res.status(400).json({ error: "Access Denied: Operators must be 18 years or older." });
  }

  const users = readUsersFromFile();
  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();

  const usernameExists = users.find(u => u.username.toLowerCase() === cleanUsername.toLowerCase());
  if (usernameExists) {
    return res.status(400).json({ error: "Username identity signature already deployed by another node." });
  }

  const emailExists = users.find(u => u.email === cleanEmail);
  if (emailExists) {
    return res.status(400).json({ error: "Email configuration already linked to an existing account node." });
  }

  const newUser = {
    id: `USR-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
    username: cleanUsername,
    email: cleanEmail,
    password: password, 
    age: userAge,
    refCode: cleanUsername.replace(/\s+/g, '').toUpperCase() + Math.floor(1000 + Math.random() * 9000),
    referredBy: incomingRefLink ? incomingRefLink.trim().toUpperCase() : null, 
    balance: 0.00,
    affiliateEarnings: 0.00,
    activePackage: "Free Tier",
    adminUnlockedAffiliate: false, 
    transactions: []
  };

  users.push(newUser);
  writeUsersToFile(users);

  console.log(`[SYSTEM REGISTRATION] Created user: ${newUser.username} | Under Parent Node: ${newUser.referredBy || 'None'}`);
  res.json({ success: true, user: newUser });
});

// ==========================================
// SIGN IN PIPELINE
// ==========================================
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password identification tokens required." });
  }

  const users = readUsersFromFile();
  const user = users.find(u => u.email === email.trim().toLowerCase() && u.password === password);

  if (!user) {
    return res.status(401).json({ error: "Invalid operational credentials matching identity database nodes." });
  }

  res.json({ success: true, user });
});

// ==========================================
// BACKEND ADMIN CONTROL: GATEWAY PROTECTION
// ==========================================

// 1. Verification endpoint used by the initial Ctrl + Shift + A prompt modal
app.post('/api/admin/verify', (req, res) => {
  const { password } = req.body;
  if (password !== SYSTEM_MASTER_PASSWORD) {
    return res.status(401).json({ error: "Access Denied: Invalid root clearance token." });
  }
  res.json({ success: true });
});

// 2. Converted to secure POST method to prevent open browser exposure
app.post('/api/admin/users', (req, res) => {
  const { password } = req.body;
  if (password !== SYSTEM_MASTER_PASSWORD) {
    return res.status(401).json({ error: "Access Denied: Core authentication missing." });
  }
  const users = readUsersFromFile();
  res.json({ success: true, users });
});

app.post('/api/admin/unlock-affiliate', (req, res) => {
  const { userId, password } = req.body;
  if (password !== SYSTEM_MASTER_PASSWORD) {
    return res.status(401).json({ error: "Access Denied: Core authentication missing." });
  }
  
  const users = readUsersFromFile();
  const user = users.find(u => u.id === userId);

  if (!user) return res.status(404).json({ error: "Target profile identity node not located." });

  user.adminUnlockedAffiliate = true; 
  writeUsersToFile(users);

  console.log(`[ADMIN ACTION] Force-unlocked affiliate matrix for user account node: ${user.username}`);
  res.json({ success: true, message: "Affiliate portal restrictions manually overridden.", user });
});

// ==========================================
// DEPOSIT, APPROVAL, AND WITHDRAWAL PIPELINES
// ==========================================
app.post('/api/deposit', upload.single('screenshot'), (req, res) => {
  const { userId, amount, txId, network } = req.body;
  const users = readUsersFromFile();
  const user = users.find(u => u.id === userId);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (!req.file) return res.status(400).json({ error: "Screenshot receipt is required." });

  user.transactions.unshift({
    id: `TX-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
    type: "Deposit", amount: parseFloat(amount), network, txId: txId || "N/A",
    screenshotUrl: `/uploads/${req.file.filename}`, status: "Pending Admin Approval", date: new Date().toISOString()
  });
  writeUsersToFile(users);
  res.json({ success: true, user });
});

app.post('/api/admin/approve-deposit', (req, res) => {
  const { userId, transactionId, password } = req.body;
  if (password !== SYSTEM_MASTER_PASSWORD) {
    return res.status(401).json({ error: "Access Denied: Core authentication missing." });
  }

  const users = readUsersFromFile();
  const user = users.find(u => u.id === userId);
  if (!user) return res.status(404).json({ error: "User not found." });

  const tx = user.transactions.find(t => t.id === transactionId);
  if (!tx || tx.status !== "Pending Admin Approval") return res.status(400).json({ error: "Invalid transaction." });

  tx.status = "Settled";
  user.balance += tx.amount;
  user.activePackage = getTierByBalance(user.balance);
  writeUsersToFile(users);
  res.json({ success: true, user });
});

app.post('/api/withdraw', (req, res) => {
  const { userId, amount } = req.body;
  const users = readUsersFromFile();
  const user = users.find(u => u.id === userId);
  const numAmount = parseFloat(amount);

  if (!user) return res.status(404).json({ error: "User not found." });
  if (user.balance < numAmount) return res.status(400).json({ error: "Insufficient balance." });

  user.balance -= numAmount;
  user.activePackage = getTierByBalance(user.balance);
  user.transactions.unshift({
    id: `TX-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
    type: "Withdrawal", amount: numAmount, status: "Settled", date: new Date().toISOString()
  });

  if (user.referredBy) {
    const sponsor = users.find(u => u.refCode === user.referredBy);
    if (sponsor) {
      const rate = COMMISSION_RATES[sponsor.activePackage] || 0;
      const commissionAmount = numAmount * rate;
      if (commissionAmount > 0) {
        sponsor.balance += commissionAmount;
        sponsor.affiliateEarnings += commissionAmount;
        sponsor.transactions.unshift({
          id: `TX-${Math.random().toString(36).substr(2, 9).toUpperCase()}`,
          type: "Affiliate Bonus", amount: commissionAmount,
          description: `${rate * 100}% Commission from ${user.username}'s withdrawal`, status: "Settled", date: new Date().toISOString()
        });
      }
    }
  }
  writeUsersToFile(users);
  res.json({ success: true, user });
});

// ==========================================
// AFFILIATE DOWNLINE FETCH
// ==========================================
app.get('/api/affiliates/:refCode', (req, res) => {
  const users = readUsersFromFile();
  const downlines = users.filter(u => u.referredBy === req.params.refCode.toUpperCase());
  res.json({ success: true, downlines: downlines.map(u => ({ username: u.username, activePackage: u.activePackage, balance: u.balance })) });
});

app.listen(5000, () => console.log("✅ Secure System Storage Engine running on port 5000"));