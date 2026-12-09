import { Component, useEffect } from 'react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import type { Page } from '../client-build.ts';
import type { Context } from '@deepseek-ai/cordis';
import type { PageProps } from './pages/shared.tsx';
import { pageView } from './page-plugin.ts';
import { Alert, Button, Skeleton } from './components.tsx';

class PageBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render() {
    return this.state.failed ? <Alert>页面渲染失败，其他页面和共享草稿仍保留。
      <Button onClick={()=>this.setState({failed:false})}>重新挂载</Button>
    </Alert> : this.props.children;
  }
}

/** React owns rendering only; the plugin owns its registered component. */
export function PageOutlet({path,client,...props}:PageProps & {path:Page;client:Context['amadeusClient']}) {
  const entry=useStore(pageView,s=>s.entries[path]);
  const error=useStore(pageView,s=>s.errors[path]);
  useEffect(()=>{void client.ensure(path);},[client,path]);
  const View=entry?.component;
  return <>
    {error && <Alert>{error} <Button onClick={()=>void client.ensure(path,true)}>重试</Button></Alert>}
    {entry && View ? <PageBoundary key={entry.incarnation}><View {...props}/></PageBoundary> : !error && <Skeleton/>}
  </>;
}
