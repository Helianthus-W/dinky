import { appInitialRequest, getAuthAndSubMenu, getProject, logout, logoutLvFa, getLicenseMess, getLicenseInfo, getUserInfo, addCollect, delCollect, queryCollect, getAllRouteByPCode } from '@service/global';
import { DATASOURCE_TYPE_MAP, HISTORY_SPACE_CODE, HISTORY_SUB_MENU, HISTORY_TOP_MENU, HISTORY_HAS_PARAM_MENU, MAIN_HELP_TIP, MENU_METHOD_NEWPAGE, MENU_METHOD_IFRAME, MENU_METHOD_ROUTER } from '@util/ConstUtil';
import { getPageStorage, setPageStorage, removePageStorage, setCurrentPage, setLicenseTip, getLicenseTip, getCurrentPage } from '@util/StorageUtil';
import { getLanguageFromCookie, isEmpty, loadLocales, generatorUUID, isAdmin, isTenantOwner, pathToMathRouter } from '@util/Utils';
import { Breadcrumb, ConfigProvider, Divider, Dropdown, Layout, Menu, Modal, Spin, Drawer } from 'antd';
import { CloseOutlined, ExclamationCircleOutlined, ImportOutlined, HomeOutlined, CodeOutlined, ControlOutlined, AppstoreOutlined, SafetyCertificateOutlined, SettingOutlined, DashboardOutlined, FolderOutlined } from '@ant-design/icons';
import 'antd/dist/antd.less';
import { initGlobalState, setDefaultMountApp } from 'qiankun';
import React, { Component, Fragment } from 'react';
import intl from 'react-intl-universal';
import { Icon, Select, HelpTip, watermark, Empty } from "@component";
import { resetStyle, logoutLv } from '@util/Utils';
import AboutModal from "../../modal/AboutModal";
import ChangePwdModal from '../../modal/ChangePwdModal';
import UserInfoModal from "../../modal/UserInfoModal";
import QiankunStart from '../../QiankunRegist';
import { ThemeContext } from "@util/ThemeContext";
import { PROJECT_DBTYPE_DIC, STORE_USER_KEY } from '@util/ConstUtil';
import MenuItem from '@component/MenuItem';
import { GlobalData } from '../../manage/DataManage';
import AIModal from '@component/AIModal';

import reactCookie from 'react-cookies';
import { findApp, findMenu, matches } from '../../microRouting.cjs';
import { attachRealtimeHost, navigateRealtime, setRealtimeHostReady } from '../../realtimeBridge';
import { REALTIME_CODE, getRealtimeMenus } from '../../service/realtime';
const { Header, Content, Sider } = Layout;
const { SubMenu } = Menu;
const { Option } = Select;
const { confirm } = Modal;
const UUID_LENGTH = 8;

class Main extends Component {
  constructor(props) {
    super(props);
    this.state = {
      menu: [],
      loading: true,
      isLicenseTip: false, // 是否有license提醒的消息
      licenseMess: '',
      allMenus: [],
      drawerOpen: false, // 全部产品展示
      collectDrawerOpen: false, // 收藏列表展示
      collectMenu: [], // 收藏菜单列表
      productList: [], // 产品列表
      curProduct: {} // 当前所属产品
    };
    this.qiankunState = {
      language: GlobalData.language,
      theme: this.context,
      user: getPageStorage(STORE_USER_KEY) || {},
      systemCode: GlobalData.__Conf__.product,
      routerChange: this.routerChange,
      goBack: this.goBack,
      routerLeaveTip: false,
      routerLeaveTipChange: this.routerLeaveTipChange,
      resetStyle: this.changeResetStyle
    };
    this.qiankunHadRegist = false;
    this.topMenuMap = {};
    this.subMenuMap = {};
    this.projectMap = {};
    this.projectList = [];
    this.helpAuthMap = {};
    this.productMenuMap = {};
  }

  componentWillUnmount() {
    this.disposed = true;
    setRealtimeHostReady(false);
    this.detachRealtime && this.detachRealtime();
    this.unblockRealtime && this.unblockRealtime();
    this.qiankunInitState && this.qiankunInitState.offGlobalStateChange();
    if (this.browserListener) window.removeEventListener('popstate', this.browserListener);
  }

  componentDidMount() {
    this.detachRealtime = attachRealtimeHost({
      route: path => this.syncRealtimeMenu(path),
      dirty: dirty => { this.realtimeDirty = dirty; },
      auth: () => { this.realtimeDirty = false; window.location.assign('/portal'); },
      logout: () => this.exitHandle({ preventDefault() {} }),
      canLeave: () => this.confirmRealtimeLeave()
    });
    this.unblockRealtime = this.props.history.block(() => {
      if (this.realtimeDirty && !window.confirm('流平台中有未保存内容，确定离开？')) return false;
      this.realtimeDirty = false;
    });
    console.log(this.context);
    this.getUser();
  }

  getUser = () => {
    const { history } = this.props;
    getUserInfo(res => {
      if (this.disposed) return;
      setPageStorage(STORE_USER_KEY, res);
      this.setState({ user: res }, () => {
        this.getAllRouter();
        this.onBrowserListener();
      });
    });
  };

  getInitial = (maps, leaveRouters) => {
    // 获取top导航、logo、水印信息、后台控制前端的配置信息

    const productCode = this.getProductCode(maps);
    // const pathname = document.location.pathname;
    // const collectMenu = getPageStorage(`main-collectProJump_${pathname}`, pathname);
    // if (collectMenu) productCode = collectMenu.product_code;
    appInitialRequest({ productCode }, (menuRes, logoRes, waterMarkRes, frontConfigRes, clusterInfoRes, favorites, products) => {
      if (this.disposed) return;
      const _menus = menuRes && menuRes.data || [];
      _menus.map(item => this.topMenuMap[item.code] = item);
      // const { topMenu, subMenu } = this.setJumpNewDefaultMenu(_menus, routerConfigRes.data.jumpRouter);
      let { topMenu, subMenu } = this.setTopDefaultMenu(_menus, maps);
      const curProduct = products?.data?.products.find(item => item.code === (productCode || GlobalData.__Conf__.defaultPro));
      this.setState({
        menu: _menus,
        curTopMenu: topMenu,
        logo: logoRes.data,
        waterMark: waterMarkRes.data,
        frontConfig: frontConfigRes.data,
        clusterInfo: clusterInfoRes.data[0],
        routerConfig: maps,
        routerLeaveTipConfig: leaveRouters,
        collectMenu: favorites.data.userFavorites,
        productList: products.data.products,
        curProduct
        // allMenus: allMenus?.data || [],
      }, () => {
        this.setWaterMark();
        if (topMenu?.pageRefType === MENU_METHOD_IFRAME) {
          if (topMenu.url.indexOf('${user}') !== -1) topMenu.url = topMenu.url.replace('${user}', this.state.user.name);
          if (!topMenu.router) topMenu.router = generatorUUID(UUID_LENGTH);
          this.setState({ loading: false }, () => this.setIframe(topMenu));
          return;
        }
        // 设置默认导航及路由
        if (topMenu) {
          topMenu.projectFlag && this.getProjectList(topMenu, subMenu);
          if (topMenu.childrenNav && !topMenu.projectFlag) {
            this.getAuthSubMenuByMenu(topMenu.code, subMenu, true);
          }
        }
        if (!_menus.length || !topMenu) {
          this.setState({ loading: false });
          this.props.history.push('/main/denied');
          return;
        }
        this.getLicenseTip();
      });
    });
  }

  getAllRouter = () => {
    getAllRouteByPCode({}, (res) => {
      const { maps, leaveRouters } = this.setRouterMap(res);
      // debugger;
      this.getInitial(maps, leaveRouters);
    });
  }

  getProductCode = (routerMaps) => {
    const pathname = document.location.pathname;
    if (this.routerIsRoot(pathname)) { // 根目录，productCode取配置文件中的
      return GlobalData.__Conf__.defaultPro;
    } else if (routerMaps[pathname]) { // 否则在allrouter中匹配，匹配到则返回，否则返回null
      return routerMaps[pathname]?.product;
    } else {
      //fix 针对产品特征特殊处理
      // 海豚调度深链（工作流/任务详情等 window.open 新开页签的合法路由）不在 allRoute 中，
      // 按前缀归属 dlite-dolphinscheduler——否则回落 defaultPro 后 view/top 按子系统过滤
      // 会丢掉海豚菜单，深链兜底分支拿不到产品上下文而误判 /main/denied（2026-11-26 实证）
      const app = findApp(GlobalData.__Conf__.apps, pathname);
      if (app && app.productCode) return app.productCode;
      if (pathname.indexOf('/dlite/studio/') !== -1) {
        return 'dlite-studio';
      }
      return GlobalData.__Conf__.defaultPro;
    }
  }

  onBrowserListener = () => {
    const _this = this;
    this.browserListener = function (e) {
      if (matches(window.location.pathname, '/realtime') && _this.state.curTopMenu && _this.state.curTopMenu.code === REALTIME_CODE) {
        _this.syncRealtimeMenu();
        return;
      }
      if (e.isTrusted) {
        const { menu, routerConfig, user } = _this.state;
        const { pathname } = window.location;
        _this.qiankunState.questUrl = _this.getCurrentAppEntry(pathname);
        _this.qiankunState.user = { ...user };
        _this.qiankunInitState = initGlobalState(_this.qiankunState);
        let { topMenu, subMenu } = _this.setTopDefaultMenu(menu, routerConfig);
        // 设置默认导航及路由
        _this.setState({
          curTopMenu: topMenu
        })
        if (topMenu) {
          topMenu.projectFlag && _this.getProjectList(topMenu, subMenu, false, true);
          if (topMenu.childrenNav && !topMenu.projectFlag) {
            _this.getAuthSubMenuByMenu(topMenu.code, subMenu, false, false, true);
          }
        }
      }
    };
    window.addEventListener('popstate', this.browserListener, false);
  }

  routerIsRoot = (pathname) => {
    return pathname === '/' || pathname === '/main';
  }

  // 设置路由的映射关系
  setRouterMap = (routerList) => {
    const maps = {};
    const leaveRouters = [];
    routerList.map(_item => {
      maps[_item.router] = _item;
      if (_item.jumpTipFlag) leaveRouters.push(_item.router);
    });
    return { maps, leaveRouters };
  };

  // 设置默认顶部导航
  setTopDefaultMenu = (menus, routerMap) => {
    const _router = window.location.pathname;
    let _defaultMenus;
    let _subMenu;
    if (this.routerIsRoot(_router)) {
      _defaultMenus = menus.filter(_item => _item?.pageRefType !== MENU_METHOD_NEWPAGE);
    } else {
      const _dealRouterConfigKeys = Object.keys(routerMap).filter(_key => routerMap[_key].isNewPage);
      let matchFlag = false;
      let pathname = decodeURIComponent(_router); // 对url进行解码
      _dealRouterConfigKeys.map(_item => {
        const _newItem = _item.replace(/\|/g, '\\|');
        console.log(_newItem);
        const { result, keys } = pathToMathRouter(_newItem);
        const match = result.exec(pathname);
        if (match) {
          matchFlag = true;
          const _routerConf = routerMap[_item];
          const newPathname = pathname.split('|')[0];
          // _routerConf.router = newPathname;
          _subMenu = { ...routerMap[_routerConf.router].leftMenu, router: newPathname };
          _defaultMenus = menus.filter(_m => _m.code === routerMap[_routerConf.router].topMenu.code)
        }
      });
      if (!matchFlag && routerMap[_router]) _defaultMenus = menus.filter(_m => _m.code === routerMap[_router].topMenu.code);
      else if (!matchFlag) {
        // 已注册的 qiankun 子应用前缀（后端菜单未配置时）回退：优先按前缀归属到对应子应用
        // （保证面包屑/左侧菜单与应用一致），无法归属时再回退到第一个顶部菜单；都不匹配才 404
        const apps = (GlobalData.__Conf__ && GlobalData.__Conf__.apps) || [];
        const hitApp = findApp(apps, _router);
        if (hitApp && hitApp.topMenuCode) {
          // 海豚调度前缀的深链（工作流/任务详情等 window.open 新开页签的合法路由，
          // 或失效旧链接）：保留当前 URL 并选中海豚产品上下文，由子应用自身路由解析——
          // 合法路径正常渲染，失效路径由子应用 404 提示页兜底。
          // 原"整页重定向 /home"会把合法详情深链劫回首页（2026-11-26 测试反馈实证）
          _defaultMenus = menus.filter(_m => _m.code === hitApp.topMenuCode);
          this.__keepDeepLinkUrl = true;
        } else if (hitApp && menus.length) {
          _defaultMenus = menus.filter(_item => _item?.pageRefType !== MENU_METHOD_NEWPAGE);
        } else {
          this.props.history.push('/404');
          return;
        }
      }
    }
    return {
      topMenu: _defaultMenus && _defaultMenus.length ? _defaultMenus[0] : null,
      subMenu: _subMenu
    };
  };

  setWaterMark = () => {
    const { user, waterMark } = this.state;
    if (!waterMark) return;
    const _other = waterMark.otherConfigJson ? JSON.parse(waterMark.otherConfigJson) : {};
    const _userName = Number(_other.usernameFlag) === 0 && user ? user.name : '';
    const _systemTime = Number(_other.timeFlag) === 0 ? _other.systemTime || '' : '';
    const content = `${_other.watermarkContent}${_userName ? '\n' + _userName : ''}${_systemTime ? '\n' + _systemTime : ''}`;
    Number(_other.watermarkFlag) === 0 && watermark({
      content,
      font: '14px "PingFang SC", "Microsoft YaHei", sans-serif',
      fillStyle: `rgba(204, 204, 204, ${_other.watermarkValue ? Number(_other.watermarkValue) : 0.2})`,
      width: '300px', height: '250px', rotate: '-15',
      containerTop: '70px', containerleft: '180px',
    });
  };

  getLicenseTip = () => {
    const { frontConfig } = this.state;
    getLicenseMess({
      productNames: frontConfig && frontConfig.productName?.join(',')
    }, (res) => {
      if (res?.warnInfo?.length) {
        this.setState({
          isLicenseTip: true,
          licenseMess: res.warnInfo.join(',')
        })
      } else {
        this.setState({
          isLicenseTip: false
        })
      }
    });
  }

  getCurrentAppEntry = (pathname) => {
    const _config = GlobalData.__Conf__;
    const curProd = pathname.split('/')[1];
    const _fapps = _config.apps.filter(_item => {
      const activeRule = _item.activeRuleStr || _item.activeRule;
      return activeRule && activeRule.split('/')[1] === curProd;
    });
    return _fapps[0] ? _fapps[0].entry : '/';
  };

  getNotCurrentAppName = (entry) => {
    const _config = GlobalData.__Conf__;
    const _fapps = _config.apps.map(_item => {
      if (_item.entry !== entry) return _item.name;
    });
    return _fapps;
  };


  // 获取项目列表
  getProjectList = (menu, subMenu, isTopMenuClick, isTrusted) => {
    getProject((projectRes) => {
      if (projectRes) {
        let { currentProject } = this.state;
        currentProject = currentProject || getPageStorage(HISTORY_SPACE_CODE);
        const authorized = projectRes.find(project => project.code === (currentProject && (currentProject.projectCode || currentProject.code)));
        currentProject = authorized ? { ...authorized, projectCode: authorized.code, projectName: authorized.cnName, projectId: authorized.id } : null;
        // 跳转后获取
        this.projectList = projectRes;
        this.projectMap = {};
        const defaultProject = !isEmpty(currentProject) ? currentProject : this.projectList.length ? this.projectList[0] : {};
        this.setState({ currentProject: !isEmpty(currentProject) ? currentProject : { ...defaultProject, projectCode: defaultProject.code, projectName: defaultProject.cnName, projectId: defaultProject.id } }, () => {
          setPageStorage(HISTORY_SPACE_CODE, this.state.currentProject);
          this.qiankunStateChange('project', this.state.currentProject);
          this.getAuthSubMenuByMenu(menu.code, subMenu, this.state.currentProject, isTopMenuClick, isTrusted);
        });
      }
    });
  };

  /**
   * 获取有权限的二级菜单
   * @param key: code 菜单唯一标识（现在用的权限code）
   * @param authCode: 权限code
   * @param leftMenu: 定位的左侧菜单, 从allRoute里面过滤出来的
   * @param currentProject： 当前项目
   * @param isTopMenuClick： 是否是点击顶部菜单请求二级菜单的，点击顶部菜单进来，需要单独处理默认子菜单， 因为window.location.pathname还是原来的，没更新过来
   */
  getAuthSubMenuByMenu = (authCode, leftMenu, currentProject, isTopMenuClick, isTrusted) => {
    if (authCode === REALTIME_CODE) {
      const requestId = this.realtimeMenuRequest = (this.realtimeMenuRequest || 0) + 1;
      this.setState({ loading: true });
      getRealtimeMenus().then(menus => {
        if (this.disposed || requestId !== this.realtimeMenuRequest || this.state.curTopMenu?.code !== REALTIME_CODE) return;
        this.realtimeMenus = menus;
        const pending = { code: 'dinky:pending', name: '流平台', router: matches(window.location.pathname, '/realtime') ? window.location.pathname + window.location.search : '/realtime', pageRefType: 3 };
        this.__keepDeepLinkUrl = matches(window.location.pathname, '/realtime');
        this.setState({ subMenu: menus, curSubMenu: pending, currentProject: null, loading: false, isEmptyPage: false }, () => {
          if (this.disposed) return;
          setRealtimeHostReady(true);
          this.registQiankun();
          this.syncRealtimeMenu();
        });
      }).catch(() => {
        if (!this.disposed && requestId === this.realtimeMenuRequest && this.state.curTopMenu?.code === REALTIME_CODE) {
          this.realtimeMenus = [];
          setRealtimeHostReady(false);
          this.setState({ subMenu: [], loading: false, isEmptyPage: true });
        }
      });
      return;
    }
    const dataType = currentProject && currentProject.type ? PROJECT_DBTYPE_DIC[currentProject.type.toLowerCase()] : '';
    const clusterInfo = this.state.clusterInfo;
    getAuthAndSubMenu(authCode, authCode, clusterInfo.controlStatus, dataType ? dataType : 0, (subMenuRes, webAuthMapRes, dbAuthMapRes, helpAuthMapRes, helpServerRes, helpMsgList) => {
      subMenuRes = subMenuRes && subMenuRes.data || [];
      webAuthMapRes = webAuthMapRes && webAuthMapRes.data || {};
      dbAuthMapRes = dbAuthMapRes && dbAuthMapRes.data || {};
      this.authMap = { ...webAuthMapRes, ...dbAuthMapRes };
      this.helpAuthMap = { ...(helpAuthMapRes.data || {}), ...(helpServerRes?.data || {}) };
      GlobalData[MAIN_HELP_TIP] = {};
      helpMsgList.data && helpMsgList.data.length && helpMsgList.data.map(_item => {
        GlobalData[MAIN_HELP_TIP][_item.navigatorCode] = _item;
      });
      // 二级菜单的值：对象/数组，如果是对象先提取成数组
      subMenuRes = this.getSubMenuByMap(this.getSubMenuByDataTypeMap(subMenuRes, dataType));
      let _curSubMenu;
      if (leftMenu) { // 新打开页面，需要重写左侧菜单的router 还有传给页面的参数
        _curSubMenu = this.filterSubMenu(subMenuRes, leftMenu.code);
        _curSubMenu.router = leftMenu.router;
        _curSubMenu.param = leftMenu.param;
        _curSubMenu.allParentCode = leftMenu.allParentCode;
      } else {
        _curSubMenu = this.getCurSubMenu(subMenuRes, isTopMenuClick);
        const storageParamMenu = getPageStorage(HISTORY_HAS_PARAM_MENU);
        if (storageParamMenu && storageParamMenu.router === _curSubMenu.router) {
          _curSubMenu.param = storageParamMenu.param;
        }
      }
      if (_curSubMenu.showPage) { // 左侧菜单点击直接跳转页面，当前页面显示空白
        this.setState({ subMenu: subMenuRes, curSubMenu: _curSubMenu, openKeys: _curSubMenu && _curSubMenu.allParentCode ? _curSubMenu.allParentCode.split(/,|\//) : null, loading: false, isEmptyPage: _curSubMenu.isOpenNew });
      }
      if (_curSubMenu?.pageRefType === MENU_METHOD_IFRAME) {
        if (_curSubMenu.url.indexOf('${user}') !== -1) _curSubMenu.url = _curSubMenu.url.replace('${user}', this.state.user.name);
        if (!_curSubMenu.router) _curSubMenu.router = generatorUUID(UUID_LENGTH);
      }
      this.setState({ subMenu: subMenuRes, curSubMenu: _curSubMenu, openKeys: _curSubMenu && _curSubMenu.allParentCode ? _curSubMenu.allParentCode.split(/,|\//) : null, loading: false, isEmptyPage: false }, () => {
        if (_curSubMenu?.pageRefType === MENU_METHOD_ROUTER && !isTrusted) { // 需要iframe嵌入
          this.registQiankun();
        } else if (_curSubMenu?.pageRefType === MENU_METHOD_IFRAME) {
          this.setIframe(_curSubMenu);
          return;
        }
      });
    });
  };

  registQiankun = () => {
    // 注册子应用， 只需注册一次
    if (!this.qiankunHadRegist) {
      this.qiankunRegist();
      this.qiankunHadRegist = true;
    }
    // 加载子应用
    this.loadApp();
  };

  getSubMenuByDataTypeMap = (subMenuRes, dataType) => {
    dataType = dataType || 'hive'; // 默认加载hive类型的菜单
    if (Array.isArray(subMenuRes)) return subMenuRes;
    // 数据处理菜单处理
    if (dataType) {
      let _dataType;
      Object.keys(DATASOURCE_TYPE_MAP).map(key => {
        if (dataType.toLowerCase() === key) _dataType = DATASOURCE_TYPE_MAP[key];
      })
      const _MenuObj = subMenuRes[_dataType];
      if (Array.isArray(_MenuObj)) return _MenuObj;
      return subMenuRes;
    }
    return subMenuRes;
  };

  // 从对象中提取菜单数组
  getSubMenuByMap = (subMenuRes) => {
    if (Array.isArray(subMenuRes)) return subMenuRes;
    // 安全中心菜单处理
    const { user, clusterInfo } = this.state;
    const _key = isAdmin(user) ? 'admin' : isTenantOwner(user) ? 'tenant' : 'user';
    const _obj = subMenuRes[_key];
    if (Array.isArray(_obj)) return _obj;
    if (clusterInfo.controlStatus) {
      return _obj.control;
    }
    return _obj.unControl;
  };

  // 设置默认路由跳转、注册主子项目通信监听
  qiankunRegist = () => {
    const { curTopMenu, curSubMenu } = this.state;
    let _registMenu;
    if (curTopMenu.childrenNav) _registMenu = curSubMenu;
    else _registMenu = curTopMenu; // 如果只有一级导航，没有二级导航时。
    if (_registMenu) {
      setDefaultMountApp(_registMenu.router);
      this.qiankunState.questUrl = this.getCurrentAppEntry(_registMenu.router);
      this.qiankunInitState = initGlobalState(this.qiankunState);
      this.qiankunInitState.onGlobalStateChange(this.qiankunGlobalStateChange);
      QiankunStart({ prefetch: [] });
    }
  };

  // 主子项目通信监听处理函数
  qiankunGlobalStateChange = (value, prev) => {
    console.log('[onGlobalStateChange - master]:', value, prev);
    this.qiankunState = value;
  };

  // 返回上一页
  goBack = () => {
    // const prevUrl = getCurrentPage();
    // const { curSubMenu, curTopMenu } = this.state;
    // const currentCode = (!curSubMenu.parentCode || curSubMenu.topCode === curTopMenu.code) ? curSubMenu.code : curSubMenu.parentCode;
    // const activeMenus = this.subMenuMap[currentCode];
    // const subMenu = activeMenus.children ? this.filterSubMenu(activeMenus.children, curSubMenu.code) : activeMenus;
    // const targetUrl = url ? url : prevUrl.url ? prevUrl.url : subMenu.url;
    // const params = window.history.state?.returnObj ? window.history.state.returnObj.params : window.history.state;
    // this.routerChange(targetUrl, params, null, true)
    this.props.history.goBack();
  }

  // 子项目- 路由控制跳转， product 为子项目路由前缀
  routerChange = (targetRouter, param, product, noProductName) => {
    setCurrentPage(window.location.pathname)
    const routerUrl = noProductName ? targetRouter : `/${product || GlobalData.__Conf__.product}${targetRouter}`;
    const _routerJump = !(this.state.routerConfig[routerUrl] && this.state.routerConfig[routerUrl].isNewPage) ? this.state.routerConfig && this.state.routerConfig[routerUrl] : null;
    if (_routerJump) {
      const _currentMenu = this.state.menu.filter(_item => _item.code === _routerJump.topMenu.code)[0];
      const _subMenu = _routerJump.leftMenu;
      _subMenu.param = param;
      _subMenu.router = routerUrl;
      if (param) {
        setPageStorage(HISTORY_HAS_PARAM_MENU, _subMenu);
      } else {
        removePageStorage(HISTORY_HAS_PARAM_MENU);
      }
      // setPageStorage(HISTORY_TOP_MENU, _currentMenu);
      // setPageStorage(HISTORY_SUB_MENU, { ...getPageStorage(HISTORY_SUB_MENU), [_routerJump.topKey]: _subMenu });
      this.setState({
        curTopMenu: _currentMenu,
      }, () => {
        this.validateRouterLeaveTip(() => {
          if (_currentMenu.projectFlag) {
            this.getProjectList({ code: _currentMenu.code, functionCode: _currentMenu.code }, _subMenu);
          } else {
            this.setState({ currentProject: null });
            this.getAuthSubMenuByMenu(_currentMenu.code, _subMenu);
          }
        });
      });
    } else {
      this.validateRouterLeaveTip(() => {
        if (param) {
          setPageStorage(HISTORY_HAS_PARAM_MENU, { param, router: routerUrl });
        } else {
          removePageStorage(HISTORY_HAS_PARAM_MENU);
        }
        // window.history.pushState(param, null, routerUrl);
        this.props.history.push({
          pathname: routerUrl,
          state: param
        })
      });
    }
    // else {
    //   const { subMenu } = this.state;
    //   const _historyTopMenuCode = getPageStorage(HISTORY_TOP_MENU).code;
    //   let _subMenu = filterTreeItem(subMenu, 'router', routerUrl);
    //   _subMenu = _subMenu || getPageStorage(HISTORY_SUB_MENU)[_historyTopMenuCode];
    //   _subMenu.router = routerUrl;
    //   _subMenu.param = param;
    //   setPageStorage(HISTORY_SUB_MENU, { ...getPageStorage(HISTORY_SUB_MENU), [_historyTopMenuCode]: _subMenu });
    // }
  };

  setIframe = (menuParam, urlKey = 'url') => {
    const frame = document.getElementById('web-main-iframe-content')
    if (frame) {
      frame.src = '';

      const timeFlag = setTimeout(() => {
        clearTimeout(timeFlag);
        frame.contentWindow.location.reload(true);
        frame.src = menuParam[urlKey];
      }, 200);
    }
    // window.history.pushState(menuParam.param || null, null, menuParam.router || menuParam.url);
    this.props.history.push({
      pathname: menuParam.router || menuParam.url,
      state: menuParam.param || null
    })
  };

  routerLeaveTipChange = (changeFlag) => {
    this.qiankunState.routerLeaveTip = changeFlag;
  };

  // 更改主题
  changeResetStyle = (data) => {
    const _themeType = resetStyle(data);
    this.qiankunStateChange('theme', _themeType);
  };

  // 工作流、etl路由离开时，如果未保存会进行提示
  validateRouterLeaveTip = (callback) => {
    if (this.realtimeDirty) {
      this.confirmRealtimeLeave().then(ok => { if (ok) callback(); });
      return;
    }
    let hasRouter = false;
    for (let i = 0; i < this.state.routerLeaveTipConfig.length; i++) {
      let _tipRouter = this.state.routerLeaveTipConfig[i];
      const pathname = window.location.pathname;
      const _newItem = _tipRouter.replace(/\|/g, '\\|');
      const { result, keys } = pathToMathRouter(_newItem);
      const match = result.exec(pathname);
      if (match) {
        _tipRouter = pathname.split('|')[0];
      }
      if (window.location.pathname.indexOf(_tipRouter) !== -1) {
        hasRouter = true;
        break;
      }
    }
    if (this.qiankunState.routerLeaveTip && hasRouter) {
      confirm({
        title: intl.get('Router_leave_Tip').defaultMessage('操作数据还未保存，确定离开当前页面？'),
        onOk: () => {
          this.qiankunState.routerLeaveTip = false;
          callback();
        },
        getContainer: () => document.getElementById('web-main')
      });
    } else {
      callback();
    }
  };

  // 面包屑控制跳转
  breadcrumbClick = (curSubMenu) => {
    curSubMenu && this.validateRouterLeaveTip(() => {
      // window.history.pushState(null, null, curSubMenu.router);
      this.props.history.push(curSubMenu.router);
    });
  };

  // 根据返回的权限code过滤二级菜单导航 authList中包含的是无权限的code码
  // filterAuthMenu = (subMenu, authList) => {
  //   for (let i = 0; i < subMenu.length; i++) {
  //     if (subMenu[i].code && authList.indexOf(this.authMap[subMenu[i].code]) !== -1) {
  //       subMenu.splice(i, 1);
  //       i--;
  //     } else if (subMenu[i].children && subMenu[i].children.length) {
  //       this.filterAuthMenu(subMenu[i].children, authList);
  //     }
  //   }
  // };

  // 设置当前模块下默认展示的二级模块目录
  getCurSubMenu = (subMenus, isTopMenuClick) => {
    const { routerConfig } = this.state;
    const pathname = window.location.pathname;
    const _curRouter = routerConfig[pathname];
    let subMenu = null;
    if (!_curRouter || isTopMenuClick) {
      const defaultSubMenu = this.getDefaultSubMenu(subMenus);
      // return defaultSubMenu;
      subMenu = { ...defaultSubMenu };
    } else {
      subMenu = this.filterSubMenu(subMenus, _curRouter.leftMenu.code);
      // parentCode: 是以逗号分隔的字符串
      // return { ...subMenu };
    }
    const allParentCode = (_curRouter && _curRouter.leftMenu) ? (_curRouter.leftMenu.allParentCode?.split(',') || []) : [];
    const curSubLeftMenu = subMenus.find(item => item.code === allParentCode[allParentCode.length - 1]);
    return { ...subMenu, leftMenu: curSubLeftMenu ? { ...curSubLeftMenu } : null };
  };

  getDefaultSubMenu = (subMenus) => {
    for (let i = 0; i < subMenus.length; i++) {
      if (subMenus[i].children && subMenus[i].children.length) {
        return this.getDefaultSubMenu(subMenus[i].children);
      } else {
        return subMenus[i];
      }
    }
  };


  // 根据code从左侧菜单列表中过滤
  filterSubMenu = (subMenus, code) => {
    for (let i = 0; i < subMenus.length; i++) {
      const _item = subMenus[i]
      if (_item.code === code) {
        if (_item.children) {
          return this.getDefaultSubMenu(_item.children)
        } else {
          return { ..._item };
        }
      } else if (_item.children && _item.children.length) {
        const _filterChild = this.filterSubMenu(_item.children, code);
        if (_filterChild) return _filterChild;
      }
    }
  };

  // 控制路由跳转
  loadApp = () => {
    const { curSubMenu, user } = this.state;
    if (!curSubMenu) return;
    if (this.__keepDeepLinkUrl) {
      // 深链直访（setTopDefaultMenu 海豚分支置位）：不 pushState 覆盖地址，
      // 由 qiankun activeRule 在当前深链上挂载子应用并自行解析路由
      this.__keepDeepLinkUrl = false;
      this.qiankunState.questUrl = this.getCurrentAppEntry(window.location.pathname);
      this.dispatchAppState();
      return;
    }
    this.qiankunState.questUrl = this.getCurrentAppEntry(curSubMenu.router);
    this.dispatchAppState();
    window.history.pushState(curSubMenu.param || null, null, curSubMenu.router);
    // this.props.history.push({
    //   pathname: curSubMenu.router,
    //   state: curSubMenu.param
    // })
  }

  // 一级导航目录点击时，获取二级导航目录，并获取一级导航目录下的所有按钮权限
  menuClick = (menuData) => {
    removePageStorage(HISTORY_HAS_PARAM_MENU);
    this.validateRouterLeaveTip(() => {
      const { curTopMenu } = this.state;
      menuData.code = menuData.code || menuData.key;
      if (menuData.code === curTopMenu.code) return;
      const _curMenu = this.topMenuMap[menuData.code];
      if (_curMenu?.pageRefType === MENU_METHOD_NEWPAGE) { // 新打开页签
        if (_curMenu.url.indexOf('${user}') !== -1) _curMenu.url = _curMenu.url.replace('${user}', this.state.user.name);
        this.openNewPage(_curMenu);
      } else if (_curMenu?.pageRefType === MENU_METHOD_IFRAME) { // iframe嵌入
        if (_curMenu.url.indexOf('${user}') !== -1) _curMenu.url = _curMenu.url.replace('${user}', this.state.user.name);
        if (!_curMenu.router) _curMenu.router = generatorUUID(UUID_LENGTH);
        this.setState({ curTopMenu: _curMenu }, () => this.setIframe(_curMenu));
      } else { // 内部路由跳转
        this.setState({ curTopMenu: _curMenu }, () => {
          if (_curMenu.projectFlag) {
            this.getProjectList({ code: menuData.code, functionCode: _curMenu.code }, null, true);
          } else {
            this.setState({ currentProject: null });
            if (_curMenu.childrenNav) {
              this.getAuthSubMenuByMenu(_curMenu.code, null, false, true);
            }
          }
        });
      }
    });
  };

  // 打开新页签
  openNewPage = (curMenu) => {
    window.open(curMenu.url, '_blank');
  };

  // 下发数据到子项目
  dispatchAppState = () => {
    // 当前菜单的权限code下发到子项目中
    const _curMenu = this.topMenuMap[this.state.curTopMenu.code];
    const { curSubMenu, user } = this.state;
    this.qiankunState.moduleAuthCode = _curMenu.code;
    this.qiankunState.theme = this.qiankunState.theme || this.context;
    this.qiankunState.user = { ...user };
    this.qiankunState.subProCode = curSubMenu.subSystemCode || '';
    this.qiankunInitState.setGlobalState(this.qiankunState);
  };

  /*
  * 二级导航点击时，加载对应的子项目app
  * */
  subMenuClick = (menuItem) => {
    if (this.state.curTopMenu && this.state.curTopMenu.code === REALTIME_CODE) {
      const menu = this.subMenuMap[menuItem.key];
      if (menu) this.validateRouterLeaveTip(() => { if (!navigateRealtime(menu.router)) this.props.history.push(menu.router); });
      return;
    }
    removePageStorage(HISTORY_HAS_PARAM_MENU);
    this.validateRouterLeaveTip(() => {
      const { curSubMenu, subMenu, routerConfig } = this.state;
      if (!curSubMenu || menuItem.key === curSubMenu.code) {
        if (curSubMenu && curSubMenu?.pageRefType === MENU_METHOD_NEWPAGE) {
          if (curSubMenu.url.indexOf('${user}') !== -1) curSubMenu.url = curSubMenu.url.replace('${user}', this.state.user.name);
          window.open(curSubMenu.url, '_blank');
        }
        return;
      }
      const _currentSubMenu = this.subMenuMap[menuItem.key];
      const _routerSubMenu = routerConfig[curSubMenu.router];
      if (_routerSubMenu) {
        const allParentCode = _routerSubMenu.leftMenu.allParentCode?.split(',') || [];
        const curSubLeftMenu = subMenu.find(item => item.code === allParentCode[allParentCode.length - 1]);
        _currentSubMenu.leftMenu = curSubLeftMenu ? { ...curSubLeftMenu } : null;
      }
      this.subMenuRouteHandle(_currentSubMenu);
    });
  };

  // onDrawerSubMenuClick = (menuData) => {
  //   removePageStorage(HISTORY_HAS_PARAM_MENU);
  //   this.validateRouterLeaveTip(() => {
  //     this.onDrawerClose();
  //     const { curSubMenu } = this.state;
  //     if (!curSubMenu || menuData.code === curSubMenu.code) {
  //       if (curSubMenu && curSubMenu?.pageRefType === MENU_METHOD_NEWPAGE) {
  //         if (curSubMenu.url.indexOf('${user}') !== -1) curSubMenu.url = curSubMenu.url.replace('${user}', this.state.user.name);
  //         window.open(curSubMenu.url, '_blank');
  //       }
  //       return;
  //     }
  //     const { curTopMenu } = this.state;
  //     let _currentSubMenu;
  //     if (menuData.children && menuData.children.length) {
  //       _currentSubMenu = menuData.children[0];
  //     } else{
  //       _currentSubMenu = menuData;
  //     }
  //     this.setState({ openKeys: _currentSubMenu.parentCode.split('/')});
  //     if (menuData.parentCode === curTopMenu.code) { // 当前一级菜单已选中
  //       this.subMenuRouteHandle(_currentSubMenu);
  //     } else { // 非当前一级菜单
  //       const topMenu = this.topMenuMap[menuData.parentCode];
  //       this.setState({ curTopMenu: topMenu }, () => {
  //         if (topMenu.projectFlag) {
  //           this.getProjectList({ code: topMenu.code, functionCode: topMenu.code }, _currentSubMenu, false);
  //         } else {
  //           this.setState({ currentProject: null });
  //           this.getAuthSubMenuByMenu(topMenu.code, _currentSubMenu, false, false);
  //         }
  //       })
  //     }
  //   });

  // };

  subMenuRouteHandle = (currentSubMenu) => {
    if (currentSubMenu?.pageRefType === MENU_METHOD_NEWPAGE) {
      if (currentSubMenu.url.indexOf('${user}') !== -1) currentSubMenu.url = currentSubMenu.url.replace('${user}', this.state.user.name);
      window.open(currentSubMenu.url, '_blank');
    } else {
      // setPageStorage(HISTORY_SUB_MENU, { ...getPageStorage(HISTORY_SUB_MENU), [getPageStorage(HISTORY_TOP_MENU).code]: this.subMenuMap[menuItem.key] });
      if (currentSubMenu?.pageRefType === MENU_METHOD_IFRAME) {
        currentSubMenu.url = currentSubMenu.url.replace('${user}', this.state.user.name);
        if (!currentSubMenu.router) currentSubMenu.router = generatorUUID(UUID_LENGTH);
        // currentSubMenu.url = currentSubMenu.url.indexOf('?') > -1 ? `${currentSubMenu.url}&time=${new Date().getTime()}` : `${currentSubMenu.url}?time=${new Date().getTime()}`;
      }
      this.setState({ curSubMenu: currentSubMenu }, () => {
        if (currentSubMenu?.pageRefType === MENU_METHOD_ROUTER) {
          this.registQiankun();
        } else {
          this.setIframe(currentSubMenu);
        }
      });
    }
  }

  /*
  * 更改项目时，向子项目下发当前选中的项目信息
  * */
  projectChange = (val) => {
    const _project = this.projectMap[val];
    const { currentProject, curTopMenu } = this.state;
    for (var key in _project) {
      currentProject[key] = _project[key]
    }
    currentProject.projectCode = val;
    currentProject.projectName = _project.cnName;
    currentProject.projectId = _project.id;
    this.setState({}, () => {
      setPageStorage(HISTORY_SPACE_CODE, currentProject);
      this.qiankunStateChange('project', currentProject);
      // this.setProjectCookie(currentProject.projectCode);
      // 项目更改后, 需要重新渲染二级菜单
      this.getAuthSubMenuByMenu(curTopMenu.code, null, _project)
    });
  };

  /*
   * 向子项目下发更改信息
   * */
  qiankunStateChange = (key, val) => {
    this.qiankunState[key] = val;
    this.setState({});
    this.qiankunInitState && this.qiankunInitState.setGlobalState(this.qiankunState);
  };

  /*
   * 二级导航打开下拉菜单
   * */
  onOpenChange = (openKeys) => {
    this.setState({ openKeys });
  };

  onCollapse = collapsed => {
    this.setState({ collapsed });
  };

  /*
  * 弹框的可见状态公用处理方法
  * */
  modalHandle = (key) => {
    this.setState({ [key]: !this.state[key] });
  };

  /*
  * 退出系统时，向子项目下发退出消息，子项目进行一些清除缓存等操作
  * */
  exitHandle = (evt) => {
    evt.preventDefault();
    this.realtimeDirty = false;
    this.qiankunStateChange('logout', true);
    const lvfa_token = reactCookie.load('lvfa_token')
    Object.keys(window.localStorage).filter(key => key.startsWith('main-')).forEach(key => window.localStorage.removeItem(key));
    if (lvfa_token) {
      logoutLv()
    } else {
      logout();
    }

  };

  helpHandle = () => {
    window.open(GlobalData.service.helpUrl, '_blank');
  };

  handleCloseMess = () => {
    this.setState({
      isLicenseTip: false
    });
    setLicenseTip(this.state.isLicenseTip);
  }

  licenseHandle = () => {
    window.open(GlobalData.service.licenseUrl, '_blank');
  };

  goHome = () => {
    const { history } = this.props;
    this.validateRouterLeaveTip(() => history.push('/portal'));
  }


  onCollectDrawerOpen = () => {
    const collectDrawerOpen = !this.state.collectDrawerOpen;
    this.setState({ collectDrawerOpen });
    if (!collectDrawerOpen) this.setState({ drawerOpen: false });
  }

  onDrawerOpen = () => {
    this.setState({ drawerOpen: !this.state.drawerOpen });
  }

  onCollectDrawerClose = () => {
    this.setState({ collectDrawerOpen: false, drawerOpen: false });
  }

  onDrawerClose = () => {
    this.setState({ drawerOpen: false });
  }

  handleOperCollect = (data, collectFlag) => {
    if (collectFlag) { // 增加收藏
      this.handleAddCollect(data);
    } else { // 收藏删除
      this.handleDelCollect(data);
    }
  };

  // 增加单个收藏菜单
  handleAddCollect = (collect) => {
    // console.log(collect);
    addCollect({
      moduleCode: collect.code,
      systemCode: collect.product_code || GlobalData.__Conf__.product || ''
    }, () => {
      this.refreshCollect();
    }
    );
  }

  // 删除单个收藏菜单
  handleDelCollect = (collect, evt) => {
    evt?.stopPropagation();
    delCollect(
      {
        moduleCode: collect.code,
        systemCode: collect.product_code || GlobalData.__Conf__.product || ''
      }, () => {
        this.refreshCollect();
      }
    );
  }

  // 刷新收藏列表
  refreshCollect = () => {
    queryCollect({
      systemCode: this.state.curProduct?.code || GlobalData.__Conf__.product || ''
    }, res => {
      this.setState({ collectMenu: res.userFavorites });
    }
    );
  }

  onDrawerSubMenuClick = (menuData) => {
    this.collectMenuClick({ key: menuData.code });
  }

  handleAllProductView = () => {
    this.setState({ drawerOpen: true });
  }

  // 点击收藏菜单跳转
  collectMenuClick = (menuItem) => {
    const collectmenu = this.productMenuMap[menuItem.key];
    if (collectmenu && collectmenu.code === REALTIME_CODE) {
      this.validateRouterLeaveTip(() => {
        this.onCollectDrawerClose();
        if (this.state.curTopMenu && this.state.curTopMenu.code === REALTIME_CODE) navigateRealtime('/realtime');
        else window.location.assign('/realtime');
      });
      return;
    }
    const allProduct = this.state.productList;
    const urlArr = collectmenu.url.split("/");
    const openUrlArr = [];
    for (let i = 3; i < urlArr.length; i++) {
      openUrlArr.push(urlArr[i]);
    }
    const product = allProduct && allProduct.find(item => item.code === collectmenu.product_code);
    if (product) collectmenu.productName = product.name;
    // 请求一下二级菜单，把所有二级菜单弄出来，url作为key来存储数据 获取所有一级菜单
    const { routerConfig } = this.state;
    const rt = `/${openUrlArr.join('/')}`;
    const _route = routerConfig[rt];
    if (_route) {
      window.open(`${process.env.NODE_ENV === "development" ? `${window.location.origin}${rt}` : collectmenu.url}`, '_blank');
    } else {
      window.open(collectmenu.url, '_blank');
    }
  };

  confirmRealtimeLeave = () => {
    if (!this.realtimeDirty) return Promise.resolve(true);
    return new Promise(resolve => confirm({
      title: '流平台中有未保存内容，确定离开？',
      onOk: () => { this.realtimeDirty = false; resolve(true); },
      onCancel: () => resolve(false)
    }));
  };

  syncRealtimeMenu = (path) => {
    if (!this.state.curTopMenu || this.state.curTopMenu.code !== REALTIME_CODE) return;
    const pathname = (path || window.location.pathname).split(/[?#]/)[0];
    const menus = this.realtimeMenus || [];
    const match = findMenu(menus, pathname);
    const curSubMenu = match ? match.item : { code: 'dinky:pending', name: menus.length ? '流平台' : '请选择租户或联系管理员开通权限', router: '/realtime', pageRefType: 3 };
    this.setState({ subMenu: menus, curSubMenu, openKeys: match ? match.parents : [], loading: false });
  };

  loopLeftSubMenu = (subMenu) => {
    return subMenu?.map(_item => {
      this.subMenuMap[_item.code] = _item;
      const menuPath = (_item.url || _item.router || '').split(/[?#]/)[0].replace(/\/$/, '');
      const realtimeIcons = { home: HomeOutlined, datastudio: CodeOutlined, devops: ControlOutlined, registration: AppstoreOutlined, auth: SafetyCertificateOutlined, settings: SettingOutlined, dashboard: DashboardOutlined };
      const RealtimeIcon = _item.code && _item.code.startsWith('dinky-menu-') ? (realtimeIcons[(_item.router || '').split('/')[2]] || FolderOutlined) : null;
      const icon = RealtimeIcon ? <RealtimeIcon /> : /(?:^|\/)structured\/db\/target$/.test(menuPath)
        ? <ImportOutlined />
        : (_item.icon ? <Icon type={_item.icon} /> : null);
      if (_item.children && _item.children.length) {
        return (
          <SubMenu icon={icon} key={_item.code} title={_item.name}>
            {this.loopLeftSubMenu(_item.children)}
          </SubMenu>
        );
      }
      return <Menu.Item icon={icon} key={_item.code}>{_item.name}</Menu.Item>;
    })
  };

  renderUserList = () => {
    return (
      <Menu className="basic-info-menus">
        <Menu.Item>
          <a onClick={this.modalHandle.bind(this, 'userModalVisible')}>
            {intl.get('Account_Info').defaultMessage('账号信息')}
          </a>
        </Menu.Item>
        <Menu.Item>
          <a onClick={this.modalHandle.bind(this, 'pwdModalVisible')}>
            {intl.get('Modify_Psw').defaultMessage('修改密码')}
          </a>
        </Menu.Item>
        {/* <Menu.Item>
          <a onClick={this.helpHandle}>
            {intl.get('Help_Doc').defaultMessage('帮助文档')}
          </a>
        </Menu.Item> */}
        <Menu.Item>
          <a onClick={this.exitHandle}>
            {intl.get('Logout').defaultMessage('退出登陆')}
          </a>
        </Menu.Item>
      </Menu>
    );
  };

  render() {
    const tip = getLicenseTip();
    const { isEmptyPage, loading, menu, user, curTopMenu, curSubMenu, subMenu, currentProject, openKeys, collapsed, userModalVisible, pwdModalVisible, frontConfig, aboutModalVisible, isLicenseTip, licenseMess, collectDrawerOpen, drawerOpen, collectMenu, productList, allMenus, curProduct, logo, showModal } = this.state;
    console.log('==========', curSubMenu, curTopMenu, subMenu, this.routerConfig);
    if (!user || !user.id) return '';
    const helpCode = curSubMenu && this.helpAuthMap ? this.helpAuthMap[curSubMenu.code] : '';
    if (loading) {
      return null;
    } else if (!menu.length) {
      return <div><Empty noImage description={intl.get('Page_Auth_Refused').defaultMessage('您无权限访问，请联系管理员')} /></div>;
    }

    const _productName = GlobalData.__Conf__.product;
    const showHelp = GlobalData.__Conf__.showHelp;
    const showAbout = GlobalData.__Conf__.showAbout;
    return (
      <>
        {(isLicenseTip && !tip) ?
          <div className='main-license-tip'>
            <span className='license-tip-word'>
              <ExclamationCircleOutlined />
              {licenseMess}
              <a className='license-upload' onClick={this.licenseHandle}>{intl.get('To_Upload').defaultMessage('前往上传')}</a>
            </span>
            <span className='license-tip-icon' onClick={this.handleCloseMess}>
              <CloseOutlined />
            </span>
          </div> : null}
        <Layout style={{ height: isLicenseTip ? "calc(100% - 36px)" : "100%" }}>
          <Header className="qiankun-header">
            <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}>
              <button
                type="button"
                className="logo logo-navigation"
                onClick={this.onCollectDrawerOpen}
                title={intl.get('Product_Navigation').defaultMessage('产品导航')}
                aria-label={intl.get('Product_Navigation').defaultMessage('产品导航')}
                aria-expanded={collectDrawerOpen}
              >
                <img
                  src={logo && logo.fileUrl ? `${GlobalData.service.portal}/${logo.fileUrl}` : '/static/common/img/logo.svg'}
                  style={GlobalData.__Conf__.logoImgStyle}
                  alt=""
                />
              </button>
              <div className="product-title">
                {curTopMenu?.name || curProduct?.name}
              </div>
              {
                curTopMenu?.projectFlag ?
                  <>
                    <Divider type="vertical" className="pro-divider" style={{ float: 'left' }} />
                    <div className="project-container">
                      <Select allowClear={false} value={currentProject ? currentProject.projectCode : null} onChange={this.projectChange}>
                        {
                          this.projectList.map(_item => {
                            this.projectMap[_item.code] = _item;
                            return <Option key={_item.code} value={_item.code} >{_item.cnName}</Option>;
                          })
                        }
                      </Select>
                    </div>
                  </> : null
              }
              <Menu
                style={{ width: `calc(100% - 340px - ${GlobalData.__Conf__?.logoStyle?.width} - 250px - 20px)`, maxWidth: `calc(100% - 320px - ${GlobalData.__Conf__?.logoStyle?.width} - 250px - 20px)` }}
                onClick={this.menuClick} triggerSubMenuAction="click" overflowedIndicator={intl.get('More').defaultMessage('更多')}
                // style={{ maxWidth: `calc(100% - ${logo && logo.fileUrl ? '540px' : '340px' })` }}
                selectedKeys={curTopMenu ? [curTopMenu.code] : []} mode="horizontal" >
                {menu.map((_menu, index) => {
                  // if (_menu.children) {
                  //   return (
                  //     <SubMenu popupClassName="top-more-sub-menu" key={_menu.code} title={_menu.name}>
                  //       {
                  //         _menu.children.map(_cItem => {
                  //           this.topMenuMap[_cItem.code] = _cItem;
                  //           return <Menu.Item key={_cItem.code}>{_cItem.name}</Menu.Item>;
                  //         })
                  //       }
                  //     </SubMenu>
                  //   );
                  // } else {
                  this.topMenuMap[_menu.code] = _menu;
                  return <Menu.Item popupClassName="top-more-sub-menu" key={_menu.code} title={_menu.name}>
                    <img className='activeBg' src="/static/common//img/active-menu-bg.svg" alt="" />
                    <img src={`/static/common/img/${_menu.subSystemCode}-${index}.svg`} alt="" width={36}/>
                    {_menu.name}
                  </Menu.Item>;
                  // }
                })}
              </Menu>
            </div>

            <div className="header-right" style={{ display: 'flex', alignItems: 'center' }}>
              <span onClick={this.modalHandle.bind(this, 'showModal')} className='hearder-ai'>
                <div className='ai-box'>
                  <img src="/static/common/img/ai.svg" alt="" />
                  <span>AI助手</span>
                </div>
              </span>
              <div className="header-right-name">
                <Dropdown overlayClassName="main-top-person-menu" overlay={this.renderUserList()} trigger="click">
                  <span className="">
                    <Icon className="user-icon" type="icon-user" />
                    <span>{user.name}</span>
                  </span>
                </Dropdown>
              </div>
            </div>
          </Header>
          <Layout className="qiankun-content-layout" id="dl-main-qiankun-content">
            <Drawer
              className="collect-product-drawer"
              width={260}
              placement="left"
              onClose={this.onCollectDrawerClose}
              closable={false}
              visible={collectDrawerOpen}
              getContainer={document.getElementById("dl-main-qiankun-content")}
            >
              <div className="all-product-view" role="button" tabIndex={0} onClick={this.goHome} onKeyDown={e => { if (e.key === 'Enter') this.goHome(); }}>
                <span className="text"><HomeOutlined /> 返回门户</span>
              </div>
              <div className={`all-product-view ${drawerOpen ? 'all-product-view-selected' : ''}`} onMouseOver={this.handleAllProductView}>
                <span className="text"><Icon type="" />{intl.get('M_ALL_Project').d('全部产品')}</span>
                <span className="right"><Icon type="icon-right" /></span>
              </div>
              {
                collectMenu?.length ?
                  <Menu onClick={this.collectMenuClick}>
                    {
                      collectMenu.map(item => {
                        return (
                          <Menu.Item key={item.code}>
                            <div>
                              <Icon type={`icon-${item.icon}`} />
                              <span>
                                {item.name}
                              </span>
                            </div>
                            <div className="collect-del-div" onClick={this.handleDelCollect.bind(this, item)}><Icon type="icon-close" className="collect-del" /></div>
                          </Menu.Item>
                        );
                      })
                    }
                  </Menu>
                  : null
              }
              {
                drawerOpen ?
                  <div className="all-product-drawer">
                    <div className="title" />
                    {
                      productList && productList.map(item => <MenuItem key={item.code} data={item} productMenuMap={this.productMenuMap} onTopItemClick={this.menuClick.bind(this, true)} onItemClick={this.onDrawerSubMenuClick} collectMenu={collectMenu} collectClick={this.handleOperCollect} />)
                    }
                  </div>
                  : null
              }
              {
                allMenus.map(item => <MenuItem data={item} onTopItemClick={this.menuClick} onItemClick={this.onDrawerSubMenuClick} />)
              }
            </Drawer>
            {/* <Drawer width={800} title={intl.get('M_ALL_Project').defaultMessage('全部产品')} placement="left" onClose={this.onDrawerClose} closable={false} visible={drawerOpen} getContainer={document.getElementById("dl-main-qiankun-content")}>
              {
                allMenus.map(item => <MenuItem key={item.code} data={item} onTopItemClick={this.menuClick} onItemClick={this.onDrawerSubMenuClick} />)
              }
            </Drawer> */}
            {
              this.props.location.pathname.indexOf('/main/denied') !== -1 ? <Empty noImage description={intl.get('Page_Auth_Refused').defaultMessage('您无权限访问，请联系管理员')} /> :
                curTopMenu.childrenNav && !curTopMenu.isIframe ?
                  <>
                    <Sider width={180} collapsedWidth={50} className="qiankun-left-nav-sider" trigger={<Icon type="icon-menu-unfold-line1" />} collapsible collapsed={collapsed} onCollapse={this.onCollapse}>

                      <Menu
                        mode="inline"
                        openKeys={openKeys || []}
                        selectedKeys={curSubMenu ? [curSubMenu.code] : []}
                        onOpenChange={this.onOpenChange}
                        inlineCollapsed={collapsed}
                        onClick={this.subMenuClick}>
                        {
                          this.loopLeftSubMenu(subMenu)
                        }
                      </Menu>
                    </Sider>
                    <Layout className="qiankun-main-layout">
                      <div className="main-breadcrumb">
                        <div className="breadcrumb-item breadcrumb-item-first">
                          <span className="breadcrumb-text">{curTopMenu.name}</span>
                        </div>
                        {
                          curSubMenu && curSubMenu.leftMenu ?
                            <div className="breadcrumb-item">
                              <span className="breadcrumb-text">{curSubMenu.leftMenu.name}</span>
                            </div> :
                            null
                        }
                        <div className="breadcrumb-item breadcrumb-item-current">
                          <span className="breadcrumb-text" onClick={this.breadcrumbClick.bind(this, curSubMenu)}>
                            {curSubMenu ? curSubMenu.name : ''}
                          </span>
                          {
                            helpCode ? <HelpTip code={helpCode} type="5" /> : null
                          }
                        </div>
                      </div>
                      {
                        curSubMenu && curSubMenu?.pageRefType === MENU_METHOD_IFRAME ?
                          <iframe width="100%" height="100%" id="web-main-iframe-content" allowFullScreen src={''} frameBorder="none" />
                          : null
                      }
                      <Content
                        id="app-container"
                        className="qiankun-site-layout-background" style={{ display: isEmptyPage || (curSubMenu && curSubMenu?.pageRefType === MENU_METHOD_IFRAME) ? 'none' : 'block' }}>
                      </Content>
                    </Layout>
                  </> :
                  <>
                    {
                      curTopMenu?.pageRefType === MENU_METHOD_IFRAME ?
                        <iframe width="100%" height="100%" id="web-main-iframe-content" allowFullScreen src={''} frameBorder="none" />
                        : null
                    }
                    <Content
                      id="app-container"
                      className="qiankun-main-layout"
                      style={{ display: isEmptyPage || curTopMenu?.pageRefType === MENU_METHOD_IFRAME ? 'none' : 'block' }}>
                    </Content>
                  </>
            }

          </Layout>
        </Layout>
        <AIModal visible={showModal} onCancel={this.modalHandle.bind(this, 'showModal')}></AIModal>
        <UserInfoModal visible={userModalVisible} user={user} onCancel={this.modalHandle.bind(this, 'userModalVisible')} />
        <ChangePwdModal visible={pwdModalVisible} user={user} onCancel={this.modalHandle.bind(this, 'pwdModalVisible')} />
        <AboutModal visible={aboutModalVisible} user={user} productNames={frontConfig && frontConfig.productName || ""} version={frontConfig ? frontConfig.version : ''} onCancel={this.modalHandle.bind(this, 'aboutModalVisible')} />
      </>
    );
  }
}
Main.contextType = ThemeContext;
export default Main;
