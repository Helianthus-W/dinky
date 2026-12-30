import React, { useState, useEffect, useRef, use } from 'react';
import intl from 'react-intl-universal';
import moment from 'moment';
import { Select, Tooltip, Button } from 'antd';
import { ThemeContext } from "@util/ThemeContext";
import ConfigItem from './component/ConfigItem';
import { getUserInfo, logout, logoutLvFa, queryHomeModuleList, getProject, getLogo } from '@service/global';
import { getPageStorage, setPageStorage, removePageStorage, setCurrentPage, setLicenseTip, getLicenseTip, getCurrentPage } from '@util/StorageUtil';
import { STORE_USER_KEY, HISTORY_SPACE_CODE } from '@util/ConstUtil';
import { logoutLv } from '@util/Utils';
import Icon, { ColorFont } from '@component/Icon';
import DividerOperation from '@component/DividerOperation';
import DetailInput from '@component/DetailInput';
import { GlobalData } from '../../manage/DataManage';
import './style/index.less';
import reactCookie from 'react-cookies';
import AIModal from '@component/AIModal';
import { useHistory } from 'react-router-dom';
const { Option } = Select;

const Home = () => {
  const history = useHistory();
  const [user, setUser] = useState();
  const [moduleList, setModuleList] = useState([]);
  const [funList, setFunList] = useState([]);
  const [projectList, setProjectList] = useState([]);
  const [project, setProject] = useState();
  const [logo, setLogo] = useState();
  const projectMap = useRef({});
  const [showModal, setShowModal]=useState(false);

  useEffect(() => {
    getUser();
    getModuleList();
    getProjectList();
    queryLogo();
  }, []);

  const getUser = () => {
    getUserInfo(res => {
      console.log(res);
      setPageStorage(STORE_USER_KEY, res);
      setUser(res);
    });
  }

  const getModuleList = () => {
    queryHomeModuleList({
      systemCode: 'portal'
    }, res => {
      console.log(res?.center?.urls);
      setModuleList(res?.center?.urls);
      setFunList(res?.right?.urls);
    })
  }

  const getProjectList = () => {
    getProject(res => {
      setProjectList(res || []);
      const historyPro = getPageStorage(HISTORY_SPACE_CODE);
      const curProject = Object.keys(historyPro).length ? historyPro : (res ? res[0] : null);
      curProject.projectCode = curProject.code;
      curProject.projectName = curProject.cnName;
      curProject.projectId = curProject.id;
      setProject(curProject);
      setPageStorage(HISTORY_SPACE_CODE, curProject);
    })
  }

  const queryLogo = () => {
    getLogo(res => {
      setLogo(res);
    })
  }

  const handleLogout = (evt) => {
    const lvfa_token = reactCookie.load('lvfa_token')
    evt.preventDefault();
    window.localStorage.clear();
    if (lvfa_token) {
      logoutLv()
    } else {
      logout();
    }
  }

  const handleJump = (data) => {
    if (data.__microEntry) {
      history.push('/realtime');
      return;
    }
    // [dolphinscheduler-integration] 本地方案入口：应用内跳转进入主框架，不走新页签
    if (data.__microEntry || data.__dsEntry) {
      window.location.href = data.url;
      return;
    }
    // console.log(data);
    // window.open(data.url, '_blank');
    const urlArr = data.url.split("/");
    const openUrlArr = [];
    for (let i = 3; i < urlArr.length; i++) {
      openUrlArr.push(urlArr[i]);
    }
    window.open(`${process.env.NODE_ENV === "development" ? `${window.location.origin}/${openUrlArr.join('/')}` : data.url}`, '_blank');
    // window.open("http://b.aijuzhao.com:2024/DataAccess/structure/db", '_blank');
  }

  const handleProjectChange = (val) => {
    const _pro = projectMap.current[val];
    _pro.projectCode = _pro.code;
    _pro.projectName = _pro.cnName;
    _pro.projectId = _pro.id;
    setProject(_pro);
    setPageStorage(HISTORY_SPACE_CODE, _pro);
  }


  return (
    <div className="home-container">
      <div className="header">
        <div className="header-logo">
          {
            logo && logo.fileUrl ?
              <img src={`${GlobalData.service.portal}/${logo.fileUrl}`} style={GlobalData.__Conf__.logoImgStyle} alt="" />
              : null
          }
          {/* <img src={`${window.location.origin}/static/main/img/logo.png`} /> */}
        </div>
        <div className="header-right">
          <div className='header-right-item hearder-ai' onClick={()=>{setShowModal(true)}}>
            <div className='ai-box'>
              <img  src="/static/common/img/ai.svg" alt="" />
            <span>AI助手</span>
            </div>
            
          </div>
          <div className="header-right-item">
            <Icon type="icon-user" />
            <span>{user?.comment || user?.name}</span>
          </div>
          <div className="header-right-item logout" onClick={handleLogout}>
            <Icon type="icon-logout" />
            <span>{intl.get('Exit').defaultMessage('退出')}</span>
          </div>
        </div>
      </div>
      <div className="content-layout">
        {/* 左侧容器 */}
        <div className="left-container">
          {/* 欢迎横幅区域 */}
          <div className="welcome-banner">
            <div className="banner-content">
              <div className="banner-text">
                <h2 className="banner-title">
                  <span>{intl.get('Portal_Welcom_Title1').defaultMessage('您好，欢迎使用')}</span>
                  <span className="banner-title-theme">{intl.get('Portal_Welcom_Title2').defaultMessage('一站式实时智能湖仓平台')}</span>
                </h2>
                <p className="banner-des">{intl.get('Portal_welcom_Text').defaultMessage('一站式数据全生命周期管理工具平台，提供集成、开发、治理、服务、分析等能力，释放数据价值')}</p>
              </div>
              {/* <div className="banner-decoration">
                <div className="chart-decoration"></div>
              </div> */}
            </div>
          </div>

          {/* 统计卡片区域 */}
          {/*   <div className="stats-section">
            <div className="stats-card">
              <div className="stats-icon">
                <Icon type="icon-database" />
              </div>
              <div className="stats-content">
                <div className="stats-title">总数据源</div>
                <div className="stats-number">128</div>
              </div>
            </div>
            <div className="stats-card">
              <div className="stats-icon">
                <Icon type="icon-task" />
              </div>
              <div className="stats-content">
                <div className="stats-title">运行任务</div>
                <div className="stats-number">24</div>
              </div>
            </div>
            <div className="stats-card">
              <div className="stats-icon">
                <Icon type="icon-chart" />
              </div>
              <div className="stats-content">
                <div className="stats-title">数据质量</div>
                <div className="stats-number">98.5%</div>
              </div>
            </div>
            <div className="stats-card">
              <div className="stats-icon">
                <Icon type="icon-user" />
              </div>
              <div className="stats-content">
                <div className="stats-title">在线用户</div>
                <div className="stats-number">15</div>
              </div>
            </div>
          </div> */}

          {/* 功能模块区域 */}
          <div className='module-container'>
            <div className="module-list">
              {/* <div className="module-header" style={{ textAlign: 'left' }}>
                <h3>{intl.get('Portal_Module_List').defaultMessage('数据全生命周期管理流程')}</h3>
              </div> */}
              <div className="module-grid">
                {
                  moduleList && moduleList.length ?
                    moduleList.map((item, index) => {
                      return (
                        <div className="module-item" key={item.id} onClick={handleJump.bind(this, item)}>
                          <div className="module-icon">
                            {item.fileName ? (
                              <img src={`${item.fileName}`} alt={item.name} />
                            ) : (
                              <ColorFont type={`${item.iconImage || 'icolor-gonggongxinxifuwu'}`} />
                            )}
                          </div>
                          <div className="module-content">
                            <div className="module-name">{item.name}</div>
                            <div className="module-desc">{item.remark || '数据管理核心功能'}</div>
                          </div>
                          {/* <div className="module-arrow">
                          <Icon type="icon-arrow-right" />
                        </div> */}
                        </div>
                      );
                    })
                    : null
                }
              </div>
            </div>
          </div>
        </div>

        {/* 右侧容器 */}
        <div className="right-container">
          {/* 用户信息卡片 */}
          {/* <div className="user-info-card">
            <div className="user-avatar">
              <Icon type="icon-user" />
            </div>  
            <div className="user-details">
              <div className="user-name">{user?.comment || user?.name}</div>
              <div className="user-role">{intl.get('Portal_User_Role').defaultMessage('数据管理员')}</div>
              <div className="user-dept">{intl.get('Portal_User_Dept').defaultMessage('管理部')}</div>
              <div className="user-login">{intl.get('Portal_Last_Login').defaultMessage('上次登录')}：{moment().format('YYYY-MM-DD HH:mm')}</div>
            </div>
            <div className="user-status">
              <div className="status-dot online"></div>
              <span>{intl.get('Portal_User_Online').defaultMessage('在线')}</span>
            </div>
          </div> */}

          {/* 项目列表 */}
          <div className="project-list">
            {/* <DividerOperation title={intl.get('Portal_Project_List').defaultMessage('项目列表')} /> */}
            <div className="pro-container">
              <div className="project-selector">
                <div className='project-icon'>
                  <img src="/static/common/img/project.svg" alt="" />
                </div>
                <div className="project-info">
                  <Select
                    bordered={false}
                    value={project ? project.code : null}
                    onChange={handleProjectChange}
                    className="main-ant-select"
                    dropdownClassName="main-ant-select-dropdown"
                    getPopupContainer={triggerNode => triggerNode.parentElement}
                    placeholder={intl.get('Portal_Select_Project').defaultMessage('请选择项目')}
                    showSearch
                    optionFilterProp="children"
                  >
                    {
                      projectList.map(_item => {
                        projectMap.current[_item.code] = _item;
                        return <Option key={_item.code} value={_item.code} >{_item.cnName}</Option>;
                      })
                    }
                  </Select>
                  <img src="/static/common/img/change-right.svg" className='change-right' alt="" />
                  <div className="project-user-time">
                    <div className='project-user'>
                      <Icon type="icon-user" />
                      <div>{project?.createUser}</div>
                    </div>
                    <div className='line'></div>
                    <div className='project-time'>
                      <Icon type="icon-clock-circle" />
                      <div>{project?.createTime ? moment(project?.createTime).format('YYYY-MM-DD HH:mm:ss') : null}</div>
                    </div>
                  </div>
                </div>
              </div>
              {project && (
                <div className="pro-detail">
                  <div className="detail-row">
                    <Tooltip title={project?.code} placement='topRight' arrowPointAtCenter="center">
                      <div className="detail-item">
                        <span className="detail-label">{intl.get('Portal_Project_Code').defaultMessage('项目编码')}：</span>
                        <span className="detail-value">{project?.code}</span>
                      </div>
                    </Tooltip>
                    {/* <Tooltip title={project?.cnName} placement='topRight' arrowPointAtCenter="center">
                      <div className="detail-item">
                        <span className="detail-label">{intl.get('Portal_Project_Name').defaultMessage('项目名称')}：</span>
                        <span className="detail-value">{project?.cnName}</span>
                      </div>
                    </Tooltip> */}
                  </div>
                  {/* <div className="detail-row">
                    <Tooltip title={project?.createUser} placement='topRight' arrowPointAtCenter="center">
                      <div className="detail-item">
                        <span className="detail-label">{intl.get('Create_User').defaultMessage('创建人')}：</span>
                        <span className="detail-value">{project?.createUser}</span>
                      </div>
                    </Tooltip>
                    <div className="detail-item">
                      <span className="detail-label">{intl.get('Create_Time').defaultMessage('创建时间')}：</span>
                      <span className="detail-value">{project?.createTime ? moment(project?.createTime).format('YYYY-MM-DD HH:mm:ss') : null}</span>
                    </div>
                  </div> */}
                  <div className="detail-row full-width">
                    <Tooltip title={project?.description} placement='topRight' arrowPointAtCenter="center">
                      <div className="detail-item">
                        <span className="detail-label">{intl.get('Portal_Project_Desc').defaultMessage('项目描述')}：</span>
                        <span className="detail-value">{project?.description || intl.get('Portal_No_Desc').defaultMessage('暂无描述')}</span>
                      </div>
                    </Tooltip>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 快捷入口 */}
          <div className="fun-list">
            <DividerOperation title={<>
              {/* <img src="/static/common/img/kjfw_icon.svg" className="fun-icon" /> */}
              {intl.get('Portal_Fun_Enter').defaultMessage('快捷入口')}
            </>} />
            <div className="fun-content">
              {
                funList && funList.length && funList.map((item, index) => {
                  // 根据索引选择不同的图标
                  let iconType = "icon-link";
                  switch (index % 6) {
                    case 0:
                      iconType = "icon-database"; // 数据地图
                      break;
                    case 1:
                      iconType = "icon-chart"; // 智能搜索
                      break;
                    case 2:
                      iconType = "icon-kuaisurumen1"; // 创建项目
                      break;
                    case 3:
                      iconType = "icon-task"; // 任务中心
                      break;
                    case 4:
                      iconType = "icon-bangzhu_help"; // AI助手
                      break;
                    case 5:
                      iconType = "icon-shield"; // 性能监控
                      break;
                    default:
                      iconType = "icon-link";
                  }

                  // 根据索引选择不同的描述文本
                  let descText = "";
                  switch (index % 6) {
                    case 0:
                      descText = "可视化数据资产全景";
                      break;
                    case 1:
                      descText = "AI驱动的语义搜索";
                      break;
                    case 2:
                      descText = "快速启动数据项目";
                      break;
                    case 3:
                      descText = "管理所有数据任务";
                      break;
                    case 4:
                      descText = "智能数据分析助手";
                      break;
                    case 5:
                      descText = "实时系统性能监控";
                      break;
                    default:
                      descText = "快速访问核心功能";
                  }

                  return (
                    <Button
                      className="fun-btn"
                      type="default"
                      key={item.code}
                      onClick={handleJump.bind(this, item)}
                      data-desc={descText}
                    >
                      {/* <Icon type={iconType} /> */}
                      <img src={`/static/common/img/kjfw_icon_${index + 1}.svg`} alt="" />
                      <div className="text-content">
                        <p className="title">{item.name}</p>
                        <p className="desc">{descText}</p>
                      </div>
                      {/* <img src="/static/common/img/kjzs_icon__.svg" className="arrow-icon" /> */}
                    </Button>
                  );
                })
              }
            </div>
          </div>
        </div>
      </div>
      <AIModal visible={showModal} onCancel={() => setShowModal(false)}></AIModal>
    </div>
  );
};
export default Home;
