# JoeRoom

JoeRoom is an offline desktop application designed to help our club
manage daily operations, employee activity, inventory, and billing.

The goal of this project is to provide a simple, reliable application
that can be handed over to future committee members with minimal
technical knowledge.

## Features

-   Employee login
-   Committee login
-   Order management
-   Inventory management
-   Menu management
-   Billing export to Excel
-   Reports
-   Automatic local database
-   Automatic backups (planned)

## Technology

### Frontend

-   React
-   Electron

### Backend

-   Python
-   FastAPI

### Database

-   SQLite (planned)

## Development

### Clone the repository

``` bash
git clone https://github.com/AVSQNJoeRoomProject/JoeRoom.git
```

### Start the backend

``` bash
cd backend
venv\Scripts\activate
uvicorn server:app --reload --host 0.0.0.0 --port 8000
```

### Start the frontend

``` bash
cd frontend
npm install
npm start
```

## Documentation

Project documentation can be found in the `docs` folder.

-   Quick Start Guide
-   Installation Guide
-   Committee User Guide
-   Developer Guide
-   Git Guide
-   Backup and Restore Guide

## Design Goals

JoeRoom is designed to be:

-   Completely offline
-   Easy to install
-   Easy to use
-   Easy to maintain
-   Simple enough for future committee members to take over

## Project Status

JoeRoom is currently under active development.

## License

This project is intended for internal club use.
