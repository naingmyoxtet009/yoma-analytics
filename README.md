# Yoma Admin Portal — PostgreSQL Analytics Full-Stack Project

## Quick Start

1. Create the PostgreSQL database and load the schema & seed data:
   ```bash
   createdb yoma_analytics
   psql -d yoma_analytics -f database/schema.sql
   ```

2. Configure and start the backend API + script injection simulator:
   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm start
   ```

3. Serve `frontend/index.html` using any static/live server (e.g., `npx serve frontend`).
