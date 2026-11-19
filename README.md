# Gym SaaS Platform

> Multi-Tenant Gym Management SaaS Platform built with Next.js 15, NestJS, Neon PostgreSQL, and Sanity.io.

## Architecture Principles
1. **Sanity-First Storage + Minimal Neon Relational Storage**
2. **Dual-Portal Surface Separation**:
   - `http://localhost:3000/dashboard`: Single Gym Owner Operations Portal (Members, Front Desk Check-In, Membership Plans, Coaches, Notices, Billing)
   - `http://localhost:3000/admin`: Super Admin Platform Control Plane (Gym fleet management, revenue analytics, provider infrastructure, suspension controls)
3. **16 Non-Negotiable Enterprise Rules**

## Project Knowledge Base
All specifications, architecture guidelines, and phase execution plans are documented in:
- [project-knowledge/README.md](./project-knowledge/README.md)
- [01_Full_Project_Knowledge_Transfer.md](./project-knowledge/01_Full_Project_Knowledge_Transfer.md)
- [02_Project_Roadmap.md](./project-knowledge/02_Project_Roadmap.md)
- [03_Provider_Connection_Flow.md](./project-knowledge/03_Provider_Connection_Flow.md)
- [04_Modules_and_Data_Flow_Rules.md](./project-knowledge/04_Modules_and_Data_Flow_Rules.md)
