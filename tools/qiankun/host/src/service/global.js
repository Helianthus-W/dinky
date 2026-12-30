import { request, multipleRequest } from "@util/Request";
import { GlobalData } from "../manage/DataManage";
import reactCookie from 'react-cookies';
import { realtimeCards, realtimeProducts, withoutLegacyDinky } from './realtime';
// [dolphinscheduler-integration] dev 等效菜单 shim：平台方在 multiMenu 完成同构配置后删除
import { shimPortalIndex, shimTopMenus, shimProducts, shimChildren, shimAllRoute, synthesizeInitialArgs, DS_PRODUCT_CODE, DS_PRODUCT_SYSTEM_CODE } from './dolphinschedulerMenuShim';

const shimChildrenArgs = (parentMenuKey, args) => {
  args[0] = shimChildren(parentMenuKey, args[0]);
  if (args[0] && Array.isArray(args[0].data)) args[0] = { ...args[0], data: withoutLegacyDinky(args[0].data) };
  return args;
};

// 获取主项目的配置文件
export async function getConfig(callback) {
  multipleRequest([request('get', process.env.NODE_ENV === "development" ? '/static/main/service_dev.json' : '/static/main/service.json'), request('get', process.env.NODE_ENV === "development" ? '/static/main/config_dev.json' : '/static/main/config.json')], callback);
};

// 获取当前的主题,并替换
export async function getTheme(callback) {
  const result = await request('post', `${GlobalData.service.portal}/appearance/getCurrentThemeCssFilePath`, { systemCode: GlobalData.__Conf__.product });
  if (result && result.data) callback(result.data);
};

// 获取当前的主题及logo,并替换
export async function getThemeAndLogo(callback) {
  multipleRequest([
    request('post', `${GlobalData.service.portal}/appearance/getCurrentThemeCssFilePath`, { systemCode: GlobalData.__Conf__.product }), // 获取css文件
    request('post', `${GlobalData.service.portal}/appearance/queryAppearanceByType`, { type: 1, systemCode: GlobalData.__Conf__.product }), // 获取logo
  ], callback);
};

export async function getLanguageMap(language, callback) {
  multipleRequest([
    request('get', `/static/child/${GlobalData.__Conf__.product}/language/language_${language}.json`),
    // request('post', `${GlobalData.service.portal}/multiMenu/manage/mapping/language/query`, {
    //   languageCode: language ? language.split('_')[0] : 'zh',
    //   subSystemCode: 'main',
    //   systemCode: GlobalData.__Conf__.product
    // })
  ], callback);
}

// 获取初始化配置
export async function getDocSetting(callback) {
  multipleRequest([
    request('post', `${GlobalData.service.portal}/appearance/queryAppearanceByType`, { type: 3, systemCode: GlobalData.__Conf__.product }), // 获取页签图标及title
    // request('post', `${GlobalData.service.portal}/appearance/queryAppearanceByType`, { type: 1, systemCode: GlobalData.__Conf__.product }), // 获取logo
  ], callback);
};


// 获取初始化配置
export async function getInitSetting(callback) {
  multipleRequest([
    request('post', `${GlobalData.service.portal}/oauth/token/getUser`),
    request('post', `${GlobalData.service.portal}/appearance/getCurrentThemeCssFilePath`, { systemCode: GlobalData.__Conf__.product }),
    request('post', `${GlobalData.service.portal}/appearance/queryAppearanceByType`, { type: 3, systemCode: GlobalData.__Conf__.product }), // 获取页签图标及title
  ], callback);
};

// 获取当前的主题,并替换
export async function getProject(callback) {
  const result = await request('post', `${GlobalData.service.base}/project/list`);
  if (result && result.data) callback(result.data);
};

// 登录
export async function login(params, callback) {
  const result = await request('post', `${GlobalData.service.portal}/sign/login`, params);
  if (result) callback(result.data);
}
// 获取当前一级菜单下的二级菜单配置项及权限
export async function getAuthAndSubMenu(parentMenuKey, parentAuthCode, controlFlag, dbType, callback) {
  const wrapped = (...args) => callback(...shimChildrenArgs(parentMenuKey, args));
  try {
    await multipleRequest([
    // request('get', `/static/child/${GlobalData.__Conf__.product}/menu/${parentMenuKey}_menu.json`), // 获取二级菜单
    request('post', `${GlobalData.service.portal}/multiMenu/view/children`, {
      parentCode: parentMenuKey,
      systemCode: GlobalData.__Conf__.product,
      controlFlag,
      dbType
    }), // 获取二级菜单
    request('get', `/static/child/${GlobalData.__Conf__.product}/auth/auth.json`), // 获取前端权限code
    request('post', `${GlobalData.service.portal}/multiMenu/manage/mapping/authCode/query`, {
      subSystemCode: 'main',
      systemCode: GlobalData.__Conf__.product
    }), // 获取后端权限code, 以后端为主，如果后端权限code不全时，使用前端配置文件中的code
    // request('post', `${GlobalData.service.portal}/auth/getProjectFunctionAuth`, { functionCode: parentAuthCode, systemCode: GlobalData.__Conf__.product }), // 获取无权限的code
    request('get', `/static/child/${GlobalData.__Conf__.product}/auth/helpAuth.json`), // 获取提示信息的一些code
    request('post', `${GlobalData.service.portal}/multiMenu/manage/mapping/helpCode/query`, {
      subSystemCode: 'main',
      systemCode: GlobalData.__Conf__.product
    }),
    request('post', `${GlobalData.service.portal}/help/getHelpMsgList`, { code: parentAuthCode, systemCode: GlobalData.__Conf__.product }),
    ], wrapped);
  } catch (e) {
    // [dolphinscheduler-integration] children 接口对未知 parentCode 可能报错，而 multipleRequest 无 catch
    // 会让主框架永久 loading：仅对本模块的菜单请求失败做兜底，其余保持原有行为
    if (parentMenuKey === DS_PRODUCT_CODE) {
      callback(
        shimChildren(parentMenuKey, null),
        { code: '000000', data: {}, msg: '' },
        { code: '000000', data: {}, msg: '' },
        { code: '000000', data: {}, msg: '' },
        { code: '000000', data: {}, msg: '' },
        { code: '000000', data: [], msg: '' }
      );
    }
  }
}

// 获取国际化语言，当前一级目录菜单
export async function appInitialRequest(params, callback) {
  try {
    await multipleRequest([
    request('post', `${GlobalData.service.portal}/multiMenu/view/top`, { systemCode: params.productCode || GlobalData.__Conf__.defaultPro }),//`${GlobalData.service.aegis}/auth/viewMainpageMenuInfo`),
    request('post', `${GlobalData.service.portal}/appearance/queryAppearanceByType`, { type: 1, systemCode: 'dlite' || GlobalData.__Conf__.defaultPro }), // 获取logo
    request('post', `${GlobalData.service.portal}/appearance/queryAppearanceByType`, { type: 4, systemCode: 'dlite' || GlobalData.__Conf__.defaultPro }), // 获取水印
    request('get', `${GlobalData.service.base}/config/getfrontconfig`),
    request('post', `${GlobalData.service.dataSource}/clusterCenterApi/getClusterCenterByQuery`), // 获取集群信息
    // request('post', `${GlobalData.service.portal}/multiMenu/view/allRoute`),
    // request('post', `${GlobalData.service.portal}/multiMenu/manage/tree`, { systemCode: params.productCode || GlobalData.__Conf__.defaultPro }),
    request('post', `${GlobalData.service.portal}/portal/favorites`, { systemCode: params.productCode || GlobalData.__Conf__.defaultPro }),
    request('post', `${GlobalData.service.portal}/portal/products`, { systemCode: params.productCode || GlobalData.__Conf__.defaultPro })
  ], async (...args) => {
    // 顶部菜单/全部产品抽屉均过滤 legacy「数据开发」（dlite-studio 旧模块已下线，入口由
    // dolphinscheduler 承接）：与 systemCode 无关，避免非 DS 上下文进入时旧菜单残留
    args[0] = shimTopMenus(args[0]);
    if (args[0] && Array.isArray(args[0].data)) args[0] = { ...args[0], data: withoutLegacyDinky(args[0].data) };
    args[6] = await realtimeProducts(shimProducts(args[6]));
    callback(...args);
  });
  } catch (e) {
    // [dolphinscheduler-integration] multipleRequest 无 catch，本模块 systemCode 下任一后端调用
    // 失败会让主框架永久 loading：仅对本模块做兜底，合成最小响应（其余产品保持原行为）
    if ((params.productCode || GlobalData.__Conf__.defaultPro) === DS_PRODUCT_SYSTEM_CODE) {
      callback(...synthesizeInitialArgs());
    }
  }
}

// 获取logo
export async function getLogo(callback) {
  const result = await request('post', `${GlobalData.service.portal}/appearance/queryAppearanceByType`, { type: 1, systemCode: 'dlite' || GlobalData.__Conf__.defaultPro });
  if (result && result.data && callback) callback(result.data);
}
// 根据登录用户id获取用户当前信息
export async function getUserInfo(callback) {
  const result = await request('post', `${GlobalData.service.portal}/oauth/token/getUser`);
  if (result && result.data && callback) callback(result.data);
}
// 修改用户信息保存接口
export async function saveUserInfo(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/user/edit`, param);
  if (result) callback(result);
}

// 退出接口
export async function logout(param) {
  request('post', `${GlobalData.service.portal}/portal/portal-logout`, param);
}
// 绿发退出接口
export async function logoutLvFa() {
  request('post',`/admin/v2/sso/logout`,{},{
    baseURL:'https://datamind.syncotechai.com:33443', // 自定义 baseURL
    headers: {
      'Authorization':reactCookie.load('lvfa_token')
    }
  });
}

// 校验密码是否正确
export async function checkPwd(param) {
  const result = await request('post', `${GlobalData.service.portal}/user/validatePassword`, param);
  if (result) return result.data;
}

// 保存新密码
export async function savePwd(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/user/changePassword`, param);
  if (result) callback();
}

// 获取license信息
export async function getLicenseInfo(param) {
  const result = await request('post', `${GlobalData.service.portal}/user/getLicenseInfo`, param);
  if (result && result.data) return result.data;
}

// 获取license过期提醒的提示
export async function getLicenseMess(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/user/licenseExpiredInfo`, param);
  if (result && result.data) callback(result.data);
}

// 删除收藏的菜单
export async function delCollect(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/portal/delProd`, param);
  if (result && result.data) callback(result.data);
}

// 新增收藏的菜单
export async function addCollect(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/portal/addProd`, param);
  if (result && result.data) callback(result.data);
}

// 刷新收藏的菜单
export async function queryCollect(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/portal/favorites`, param);
  if (result && result.data) callback(result.data);
}

// 刷新收藏的菜单
export async function getAllRouteByPCode(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/multiMenu/view/allRoute`, param);
  if (result && result.data) callback(withoutLegacyDinky(shimAllRoute(result.data)));
}

// 获取首页模块
export async function queryHomeModuleList(param, callback) {
  const result = await request('post', `${GlobalData.service.portal}/portal/index`, param);
  if (result && result.data) callback(await realtimeCards(shimPortalIndex(result.data)));
}
