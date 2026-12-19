# StarWave

Connect brands and influencers with a simple, fast web app. Creators build profiles and clients manage events, bookings, and saved influencers.

## 🚀 Live Demo

**Deployed Application:** https://starwave-48dr.onrender.com

**Demo Video:** https://www.youtube.com/watch?v=raAGs1JHG-0&t=279s

## 📋 Setup Steps

### Prerequisites
- Node.js >= 18
- MySQL 8+

### Installation

1. Clone the repository:
```bash
git clone https://github.com/yourusername/starwave.git
cd starwave
```

2. Install dependencies:
```bash
npm install
```

3. Copy `.env.example` to `.env` and fill in your local configuration. Use `CLOUD_DB` for the MySQL connection URL, the `CLOUDINARY_*` values for uploads, and `EMAIL_USER` and `EMAIL_PASS` for the current Gmail sender. Keep populated environment files outside version control.

4. Restore a MySQL backup or provision the database and tables referenced by the app. `database/project.sql` is currently empty:
   - `users` (email, pwd, utype, status)
   - `iprofile` (influencer profile, includes `picpath`)
   - `cprofile` (client profile)
   - `events` (client events)
   - `savedinfluencers` (client ↔ influencer favorites)

5. Start the server:
```bash
npm start
```

6. Open the app: `http://localhost:3000/`

## 🛠️ Tech Stack Used

### Frontend
- HTML, CSS, JavaScript
- jQuery
- Bootstrap 5
- Font Awesome

### Backend
- Node.js
- Express.js (`server.js`)
- RESTful API architecture

### Database
- MySQL (`mysql2`)

### Additional Technologies
- **File Uploads:** `express-fileupload` + Cloudinary
- **Email Service:** Nodemailer (Gmail App Password)
- **Utilities:** `dotenv`, `cors`

## ✨ Key Features

### Frontend Features
- Responsive design with Bootstrap 5
- Interactive UI for profile management
- Real-time booking system
- Event management dashboard
- Influencer search and filtering

### Backend Features
- RESTful API endpoints for CRUD operations
- User authentication and authorization
- Admin and user role management
- Profile image upload to cloud storage
- Email notifications via Nodemailer

### Database Operations
- Complete CRUD operations for users, profiles, events
- Relational data management (client-influencer connections)
- Saved influencers functionality

## 📝 Assumptions & Bonus Features Implemented

### Core Assumptions
- Admin login uses environment credentials; regular users authenticate against the `users` table (`server.js:104`)
- For demo purposes, passwords are stored in plaintext; `bcryptjs` is available and recommended for production hashing
- Profile image uploads are handled via Cloudinary (`server.js:185–204`, `server.js:470–478`)
- Dynamic profile updates only modify provided fields (`server.js:326–387`)

### Bonus Features ⭐
- **Full-stack Integration:** Complete frontend + backend + database implementation
- **Cloud Deployment:** Application deployed and accessible via live URL
- **Advanced Search:** Influencer finder with filtering by category, location, and name (`server.js:837–864`)
- **Dashboard Metrics:** Client dashboard with analytics and metrics (`server.js:790–829`)
- **Saved Favorites:** Complete CRUD for saved influencers feature (`server.js:900–999`)
- **Cloud Storage:** Cloudinary integration for image management
- **Email Integration:** Automated email notifications using Nodemailer

## 🎯 API Endpoints

### Authentication
- `POST /login-process` - User/Admin login
- `POST /signup-process` - User registration

### Profile Management
- `GET /iprofile/:email` - Get influencer profile
- `POST /iprofile` - Create/Update influencer profile
- `GET /cprofile/:email` - Get client profile
- `POST /cprofile` - Create/Update client profile

### Events & Bookings
- `GET /events` - Fetch all events
- `POST /events` - Create new event
- `PUT /events/:id` - Update event
- `DELETE /events/:id` - Delete event

### Search & Discovery
- `GET /influencer-finder` - Search influencers with filters

### Favorites
- `POST /savedinfluencers` - Save influencer
- `GET /savedinfluencers/:clientEmail` - Get saved influencers
- `DELETE /savedinfluencers/:id` - Remove saved influencer

## 📊 Database Schema

### Tables
1. **users** - User authentication and type management
2. **iprofile** - Influencer profile data
3. **cprofile** - Client profile data
4. **events** - Event listings and management
5. **savedinfluencers** - Client-influencer connections

## Deployment

The current authentication is suitable only for isolated development. Before public deployment, replace plaintext passwords, add server-side sessions, and enforce roles and record ownership on the server.

1. In the [Aiven Console](https://console.aiven.io/), open the relevant organization, project, and MySQL service. Use the service's **Overview** page for connection details and its CA certificate. Back up any data you need to keep and configure the app to verify the database connection with TLS.
2. In the [Render Dashboard](https://dashboard.render.com/), use a Node web service with `npm ci` as the build command and `npm start` as the start command. Set configuration in the service's **Environment** tab and let Render supply `PORT`.
3. Use an HTTPS email API on a free Render web service. The current Gmail SMTP transport requires a paid Render instance because the free tier blocks its outbound SMTP ports.
4. Smoke-test login, password reset, profile upload, and access controls before enabling production traffic.

## 📧 Contact

For questions or issues, please contact: live.akshatraj@gmail.com
