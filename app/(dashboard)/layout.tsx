import type {ReactNode} from 'react';
import Dashboard from '../dashboard';

// Keep one dashboard instance across the five routes so polling and local UI state survive navigation.
export default function DashboardLayout({children}:{children:ReactNode}){
 return <><Dashboard/>{children}</>;
}
