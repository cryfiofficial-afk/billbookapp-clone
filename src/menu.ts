import { ArrowDownToLine, ArrowUpFromLine, BarChart3, Bell, Calculator, CalendarClock, ClipboardList, FileMinus2, FilePlus2, FileText, Home, Landmark, MessageCircle, Package, QrCode, ReceiptIndianRupee, Settings, ShoppingCart, Store, Truck, Undo2, UserCheck, Users, Wallet, Warehouse, Zap } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

// Link, name, icon, where it shows (both = also in the phone bar), and whether staff mode keeps it
type Entry = [link: string, name: string, icon: LucideIcon, on: 'both' | 'both after' | 'wide', staff: boolean]
export const MENU: [group: string, items: Entry[]][] = [
  ['', [['', 'Dashboard', Home, 'both', true], ['parties', 'Parties', Users, 'both after', true], ['items', 'Items', Package, 'wide', true], ['godowns', 'Godowns', Warehouse, 'wide', true]]],
  ['Sales', [['docs/sale', 'Sales Invoices', ReceiptIndianRupee, 'both', true], ['docs/quote', 'Quotations', FileText, 'wide', true], ['payments/in', 'Payment In', ArrowDownToLine, 'wide', true], ['docs/saleReturn', 'Sales Returns', Undo2, 'wide', true], ['docs/creditNote', 'Credit Notes', FileMinus2, 'wide', true], ['docs/challan', 'Delivery Challans', Truck, 'wide', true], ['docs/proforma', 'Proforma Invoices', ClipboardList, 'wide', true]]],
  ['Purchases', [['docs/purchase', 'Purchase Invoices', ShoppingCart, 'wide', true], ['payments/out', 'Payment Out', ArrowUpFromLine, 'wide', true], ['docs/purchaseReturn', 'Purchase Returns', Undo2, 'wide', true], ['docs/debitNote', 'Debit Notes', FilePlus2, 'wide', true], ['docs/po', 'Purchase Orders', ClipboardList, 'wide', true]]],
  ['Accounts', [['pos', 'POS Billing', Zap, 'wide', true], ['cash', 'Cash & Bank', Landmark, 'wide', false], ['expenses', 'Expenses', Wallet, 'wide', false], ['autos', 'Automated Bills', CalendarClock, 'wide', false], ['reports', 'Reports', BarChart3, 'wide', false], ['calculator', 'Calculator', Calculator, 'wide', true]]],
  ['Business', [['staff', 'Staff & Payroll', UserCheck, 'wide', false], ['store', 'Online Store', Store, 'wide', true], ['upi', 'UPI Payment Link', QrCode, 'wide', true], ['marketing', 'WhatsApp Marketing', MessageCircle, 'wide', true], ['reminders', 'Reminders', Bell, 'wide', true], ['parties/transporter', 'Transporters', Truck, 'wide', true]]],
  ['Setup', [['settings', 'Settings', Settings, 'wide', false]]],
]
