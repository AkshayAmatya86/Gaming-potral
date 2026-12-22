
# 🎮 Gaming Portal

### Your Gaming Marketplace. Your Gaming Community.

Gaming Portal is a full-stack gaming marketplace and community platform designed to bring gaming products, digital goods, and gaming discussions together in one place.

Explore products, manage purchases, connect with other gamers, and enjoy a unified gaming experience.

---

## ✨ Features

### 🛒 Gaming Marketplace
- Browse gaming products and accessories.
- Explore digital and physical products.
- Search, filter, and sort products.
- View detailed product information.
- Add products to cart.
- Manage your wishlist.
- Discover discounts and offers.

### 💳 Shopping & Payments
- Shopping cart management.
- Checkout and order creation.
- Cash on Delivery.
- eSewa integration.
- Khalti integration.
- Payment verification.
- Order management.

### 🎮 Gaming Community
- Create gaming discussions.
- Browse community categories.
- Comment and reply to posts.
- React to discussions.
- Save discussions.
- Explore user profiles.
- Follow other users.
- Receive notifications.
- Report inappropriate content.
- Community moderation.

### 👤 Customer Dashboard
- Account overview.
- Order history.
- Digital product keys.
- Wishlist management.
- Profile management.

### ⚙️ Admin Dashboard
- Dashboard overview.
- Product management.
- Order management.
- Inventory management.
- Customer management.
- Payment monitoring.
- Review management.
- Community moderation.
- Sales reports.
- Notifications.

### 🔐 Security
- Password hashing.
- Server-managed authentication.
- HTTP-only cookies.
- Role-based authorization.
- Input validation.
- Secure file uploads.
- Customer data protection.
- Server-side payment verification.

---

## 🖥️ Screenshots

<!-- Add your screenshots inside docs/screenshots/ -->

### Marketplace
![Gaming Marketplace](docs/screenshots/marketplace.png)

### Gaming Community
![Gaming Community](docs/screenshots/community.png)

### Customer Dashboard
![Customer Dashboard](docs/screenshots/customer-dashboard.png)

### Admin Dashboard
![Admin Dashboard](docs/screenshots/admin-dashboard.png)

---

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| HTML5 | Website structure |
| CSS3 | Styling and responsive design |
| JavaScript | Frontend functionality |
| Node.js | Backend runtime |
| Express.js | Backend framework |
| TypeScript | Backend development |
| PostgreSQL | Database |
| Drizzle ORM | Database management |
| Firebase | Authentication integration |
| Zod | Data validation |
| eSewa | Payment integration |
| Khalti | Payment integration |

---

## 📁 Project Structure

```text
Gaming-Portal/
│
├── client/
│   ├── Gamingportal.html
│   ├── product.html
│   ├── community.html
│   ├── customer.html
│   ├── admin.html
│   ├── Signin/
│   ├── css/
│   ├── js/
│   └── assets/
│
├── server/
│   ├── config/
│   ├── db/
│   ├── middleware/
│   ├── routes/
│   ├── services/
│   ├── utils/
│   └── validators/
│
├── tests/
├── .env.example
├── package.json
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites

- Node.js
- npm
- PostgreSQL
- Git

### 1. Clone the repository

```bash
git clone YOUR_REPOSITORY_URL
```

### 2. Navigate to the project

```bash
cd Gaming-Portal
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure environment variables

Create a `.env` file using the provided example:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Configure your database credentials and other required environment variables.

### 5. Initialize the database

Create your PostgreSQL database and run the existing Drizzle migration commands.

### 6. Start the development server

```bash
npm run dev
```

Open your browser:

```text
http://localhost:3000
```

---

## 🔌 API Overview

| Endpoint | Purpose |
|---|---|
| `/api/health` | Server health |
| `/api/auth` | Authentication |
| `/api/products` | Product catalog |
| `/api/cart` | Shopping cart |
| `/api/orders` | Order management |
| `/api/payments` | Payment processing |
| `/api/reviews` | Product reviews |
| `/api/community` | Gaming community |
| `/api/admin` | Administrator operations |
| `/api/uploads` | File uploads |

---

## 🧪 Testing

Run the build:

```bash
npm run build
```

Run automated tests:

```bash
npm test
```

Run lint checks:

```bash
npm run lint
```

---

## 🌱 Project Vision

Gaming Portal brings gaming commerce and community interaction together.

The platform aims to provide gamers with a convenient environment to discover products, manage purchases, and interact with other members of the gaming community.

**One platform. Two experiences. Marketplace meets Community.**

---

## 🔒 Security

- Keep environment variables private.
- Never commit `.env` files.
- Never expose payment credentials.
- Use HTTPS in production.
- Protect administrator credentials.
- Configure payment gateways with valid merchant credentials.
- Restrict database access.

---

## 📌 Project Status

An evolving full-stack gaming marketplace and community platform.

Live payment processing and external service integrations require valid credentials and production configuration.

---

## 📄 License

Add an appropriate open-source license before permitting redistribution or reuse.
