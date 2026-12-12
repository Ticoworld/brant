import {notFound} from 'next/navigation';
import Lab from './lab';
import './lab.css';

/** Isolated design specification. Not part of the public product: only served when explicitly enabled. */
export const metadata = {title: 'Brant design lab', robots: {index: false, follow: false}};
export default function Page(){
  if(process.env.NEXT_PUBLIC_BRANT_DESIGN_LAB!=='1')notFound();
  return <Lab/>;
}
