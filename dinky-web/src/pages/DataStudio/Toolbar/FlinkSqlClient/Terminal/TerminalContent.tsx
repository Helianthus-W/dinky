/*
 *
 *  Licensed to the Apache Software Foundation (ASF) under one or more
 *  contributor license agreements.  See the NOTICE file distributed with
 *  this work for additional information regarding copyright ownership.
 *  The ASF licenses this file to You under the Apache License, Version 2.0
 *  (the "License"); you may not use this file except in compliance with
 *  the License.  You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 *  Unless required by applicable law or agreed to in writing, software
 *  distributed under the License is distributed on an "AS IS" BASIS,
 *  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *  See the License for the specific language governing permissions and
 *  limitations under the License.
 *
 */

import React, { useEffect, useRef } from 'react';
import { isPortalMode, portalSqlTerminalUrl, onPortalSessionEnd } from '@/utils/portal';
import { onMicroDispose } from '@/utils/microApp';
import { AsciiCode, HEART_TNERVAL, KeyCode, TerminalEvent, TermProps } from './TerminalConfig';
import { TOKEN_KEY } from '@/services/constants';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import './xterm.css';

const TerminalContent: React.FC<TermProps> = (props) => {
  const { mode, wsUrl, backspaceAsCtrlH, fontSize, initSql, sessionId, connectAddress } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  // const currentData = tabsItem.params.taskData;

  let term: Terminal;
  let ws: WebSocket;
  let resizeTerminal: () => void;
  let heartInterval: NodeJS.Timeout;

  const sendWs = (data: any, type: string) => {
    ws.send(JSON.stringify({ type: type, data: data }));
  };

  const CheckWebSocket = (ws: WebSocket) => {
    return ws?.readyState === WebSocket.OPEN;
  };

  const preprocessInput = (data: any) => {
    if (backspaceAsCtrlH) {
      if (data.charCodeAt(0) === AsciiCode.Delete) {
        data = String.fromCharCode(KeyCode.Backspace);
      }
    }
    if (data.charCodeAt(0) === AsciiCode.EndOfText) {
      data = String.fromCharCode(AsciiCode.Substitute);
    }
    if (data === '\r') {
      data = '\n';
    }
    return data;
  };

  const connectWs = (term: Terminal) => {
    const termCols = term.cols;
    const termRows = term.rows;

    const token = isPortalMode()
      ? ''
      : JSON.parse(localStorage.getItem(TOKEN_KEY) ?? '{}')?.tokenValue;
    const params = `mode=${mode}&cols=${termCols}&rows=${termRows}&sessionId=${sessionId}&initSql=${encodeURIComponent(initSql ?? '')}&connectAddress=${connectAddress}&token=${encodeURIComponent(token ?? '')}`;

    ws = new WebSocket(
      isPortalMode()
        ? portalSqlTerminalUrl(props.clusterId!, termCols, termRows)
        : `${wsUrl}/?${params}`
    );

    ws.binaryType = 'arraybuffer';
    ws.onopen = function () {
      if (isPortalMode()) sendWs(initSql || '', 'TERM_INIT');
      if (heartInterval) {
        clearInterval(heartInterval);
      }
      heartInterval = setInterval(() => {
        if (!CheckWebSocket(ws)) {
          clearInterval(heartInterval);
        } else {
          sendWs('PING', TerminalEvent.TERM_HEART_EVENT);
        }
      }, HEART_TNERVAL);
    };

    ws.onclose = function (evt: CloseEvent) {
      clearInterval(heartInterval);
      term.writeln('\nThe connection closed: ' + evt.code + ' ' + evt.reason);
    };

    ws.onerror = function (evt: Event) {
      term.write('\nThe connection  error:' + evt);
    };

    ws.onmessage = function (e: MessageEvent) {
      if (typeof e.data === 'object') {
        const data = new Uint8Array(e.data);
        if (data.length == 1 && data[0] === KeyCode.Backspace) {
          term.write('\b \b');
        } else {
          term.write(data);
        }
      } else {
        //预留接口
        term.write(e.data.replace('\r', '\n\n'));
      }
    };
  };

  const createTerminal = () => {
    if (term) {
      return term;
    } else {
      const terminal = new Terminal({
        // rendererType: "canvas", //渲染类型
        // cols: this.cols,// 设置之后会输入多行之后覆盖现象
        // convertEol: true, //启用时，光标将设置为下一行的开头
        scrollback: 1000, //终端中的回滚量
        fontSize: fontSize, //字体大小
        // disableStdin: false, //是否应禁用输入。
        // cursorStyle: "block", //光标样式
        // cursorBlink: true, //光标闪烁
        // tabStopWidth: 4,
        theme: {
          // foreground: "black", //字体
          // background: "#000000", //背景色
          // cursor: "help" //设置光标
        }
      });
      const fitAddon = new FitAddon();
      terminal.loadAddon(fitAddon);
      terminal.open(containerRef.current!);
      fitAddon.fit();
      terminal.focus();
      resizeTerminal = () => fitAddon.fit();
      window.addEventListener('resize', resizeTerminal);
      return terminal;
    }
  };

  const initAll = () => {
    if (!term) {
      term = createTerminal();
    }
    term.onData((data) => {
      if (!CheckWebSocket(ws)) {
        console.error('ws not activated');
        return;
      }
      // this.lastSendTime = new Date();
      data = preprocessInput(data);
      sendWs(data, TerminalEvent.TERM_KEY_EVENT);
    });

    term.onResize(({ cols, rows }) => {
      if (!CheckWebSocket(ws)) {
        return;
      }
      sendWs(JSON.stringify({ columns: cols, rows }), TerminalEvent.TERM_RESIZE);
    });
    connectWs(term);
  };

  useEffect(() => {
    initAll();
    const close = () => {
      clearInterval(heartInterval);
      if (ws && ws.readyState < WebSocket.CLOSING) ws.close();
    };
    const offPortal = onPortalSessionEnd(close);
    const offMicro = onMicroDispose(close);
    return () => {
      offPortal();
      offMicro();
      close();
      window.removeEventListener('resize', resizeTerminal);
      term?.dispose();
    };
  }, []);

  return <div ref={containerRef} style={{ height: '100%', minHeight: 300 }}></div>;
};

export default TerminalContent;
