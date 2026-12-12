import {notFound} from 'next/navigation';
import Fixture from './fixture';
import '../lab.css';

/** Fixture harness for the batch interface. Gated like the rest of the design lab. */
export const metadata = {title: 'Brant batch fixture', robots: {index: false, follow: false}};
export default function Page(){
  if(process.env.NEXT_PUBLIC_BRANT_DESIGN_LAB!=='1')notFound();
  return <Fixture/>;
}
