import { lazyPage } from "./lib/lazyPage";
import Layout from "./Layout.jsx";

const Dashboard = lazyPage(() => import("./pages/Dashboard"));
const Clients = lazyPage(() => import("./pages/Clients"));
const Inspections = lazyPage(() => import("./pages/Inspections"));
const Invoices = lazyPage(() => import("./pages/Invoices"));
const Settings = lazyPage(() => import("./pages/Settings"));
const InspectionForm = lazyPage(() => import("./pages/InspectionForm"));
const InvoiceForm = lazyPage(() => import("./pages/InvoiceForm"));
const Properties = lazyPage(() => import("./pages/Properties"));
const InspectionReport = lazyPage(() => import("./pages/InspectionReport"));
const Login = lazyPage(() => import("./pages/Login"));
const ResetPassword = lazyPage(() => import("./pages/ResetPassword"));

export const PAGES = {
    Dashboard, Clients, Inspections, Invoices, Settings,
    InspectionForm, InvoiceForm, Properties, InspectionReport,
    Login, ResetPassword,
};

export const pagesConfig = {
    mainPage: "Dashboard",
    Pages: PAGES,
    Layout,
};
